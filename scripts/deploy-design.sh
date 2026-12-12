#!/usr/bin/env bash
# Запуск в консоли RUVDS. Сборка без остановки сайта, затем замена только контейнера app.
set -Eeuo pipefail
umask 077
cd /opt/igrodrom
base=9c70b34b7002eeafee0a177d12846700895145ed
release=${1:?Укажите хеш коммита релиза}
reuse_backup=${2:-}
if [[ -n "$reuse_backup" ]]; then
  [[ "$reuse_backup" =~ ^/var/backups/igrodrom/design-[0-9]{8}-[0-9]{6}$ ]]
  [[ -s "$reuse_backup/igrodrom.db" && -s "$reuse_backup/data.tgz" ]]
  gzip -t "$reuse_backup/data.tgz"
fi
[[ "$release" =~ ^[a-f0-9]{40}$ ]] || exit 2
live_head=$(git rev-parse HEAD)
free_before_kib=$(df -Pk /var/lib/docker | awk 'END {print $4}')
if (( free_before_kib < 1572864 )); then
  printf '%s\n' 'Для сборки нужно не менее 1,5 ГБ свободного места. Контейнер не переключался.'
  exit 2
fi
git fetch https://github.com/TopSteam53/igrodrom.git refs/heads/release/playgamely-design-games
git merge-base --is-ancestor "$release" FETCH_HEAD && git merge-base --is-ancestor "$base" "$release"
stage=$(mktemp -d /tmp/playgamely-design.XXXXXX)
backup="/var/backups/igrodrom/design-$(date +%Y%m%d-%H%M%S)"
rollback=false
publish_started=false
cleanup() {
  local status=$?
  trap - EXIT
  if "$publish_started"; then
    while IFS= read -r file; do
      if [[ -f "$backup/source/$file" ]]; then
        cp -p "$backup/source/$file" "$file"
      elif [[ -f "$file" ]]; then
        rm -f "$file"
      fi
    done < "$backup/paths"
  fi
  if "$rollback"; then
    docker compose logs --tail=30 app > "$backup/failed-app.log" 2>&1 || true
    printf '%s\n' 'Проверка после запуска не прошла. Возвращаю прежний образ.'
    docker compose -f docker-compose.yml -f "$backup/rollback.yml" up -d --no-deps --no-build --force-recreate app || true
  fi
  git worktree remove --force "$stage" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT
git worktree add --detach "$stage" "$live_head"
# Снимок текущего кода, включая файлы, добавленные на сервере вручную.
# Файлы окружения и база не копируются в Git.
for dir in public server; do
  cp -a "$dir/." "$stage/$dir/"
done
cp -p Dockerfile package.json "$stage/"
# Эти два файла уже сравнивались по действующим страницам, поэтому берём
# их точные исходники из образа, который обслуживает сайт.
docker compose cp app:/app/public/index.html "$stage/public/index.html"
docker compose cp app:/app/public/games/ballsort/index.html "$stage/public/games/ballsort/index.html"
git -C "$stage" add public server Dockerfile package.json
git -C "$stage" -c user.name='PlayGamely Deploy' -c user.email=deploy@playgamely.ru \
  commit --allow-empty -m "Снимок кода VPS перед выкладкой"
snapshot=$(git -C "$stage" rev-parse HEAD)
if ! git diff --binary "$base" "$release" -- public server   ':!public/games/catalog.json' ':!public/index.html' ':!public/account.html' ':!public/admin.html'   ':!public/cabinet.html' ':!public/developers.html' ':!public/games/ballsort/index.html' ':!server/app.js'  | git -C "$stage" apply --3way; then
  printf '%s\n' 'Релиз расходится с кодом VPS. Контейнеры и рабочие файлы не менялись.'
  git -C "$stage" diff --name-only --diff-filter=U
  exit 2
fi
git show "$release:scripts/port-design.py" > "$stage/.port-design.py"
python3 "$stage/.port-design.py" "$stage" "$release"
rm -f "$stage/.port-design.py"
git -C "$stage" add public server
# Обновляем описания одной игры в локальном каталоге. Игры, добавленные на VPS, остаются.
python3 - "$stage" <<'PY_CATALOG'
import json, pathlib, sys
root = pathlib.Path(sys.argv[1])
file = root / 'public/games/catalog.json'
data = json.loads(file.read_text())
meta = json.loads((root / 'public/games/ballsort/meta.json').read_text())
for game in data['games']:
    if game['id'] == 'ballsort':
        game.update({key: meta[key] for key in ('description', 'how_to_play')})
file.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
PY_CATALOG
git -C "$stage" add public/games/catalog.json
if git -C "$stage" diff --cached --quiet; then
  printf '%s\n' 'Эти файлы уже применены.'
  exit 0
fi
container=$(docker compose ps -q app)
[[ -n "$container" ]] || { printf '%s\n' 'Контейнер app не запущен'; exit 2; }
play_hash=$(docker compose exec -T app sha256sum /data/games/3c852adb8e21d886/js/game.js | cut -d' ' -f1)
[[ "$play_hash" == baf954e5ef2326425fac311de9a27bc7bd37829f70316edef80e34feefaef110 ]] || {
  printf '%s\n' 'На VPS обнаружена другая сборка «Перекупа». Нужна сверка перед обновлением.'
  exit 2
}
new_image="playgamely-design:${release:0:12}"
old_image="playgamely-rollback:${live_head:0:12}-$(date +%s)"
# Снимок собирается с umask 077. Файлы образа должны читаться пользователем node.
chmod -R a+rX "$stage/public" "$stage/server"
chmod a+r "$stage/Dockerfile" "$stage/package.json"
docker build -t "$new_image" "$stage"
docker run --rm --network none --entrypoint sh "$new_image" -ec '
  unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
  node server/index.js & server_pid=$!
  trap "kill $server_pid 2>/dev/null || true" EXIT
  for attempt in $(seq 1 30); do
    kill -0 "$server_pid"
    if wget -qO /tmp/health.json http://127.0.0.1:3000/healthz; then
      grep -q "\"ok\":true" /tmp/health.json
      exit 0
    fi
    sleep 1
  done
  exit 1
'
docker tag "$(docker inspect --format '{{.Image}}' "$container")" "$old_image"
mkdir -p "$backup"
# Архив пишется на VPS вместе с базой. Оставляем запас для WAL и новых запросов.
data_kib=$(docker compose exec -T app du -sk /data | awk '{print $1}')
free_kib=$(df -Pk "$backup" | awk 'END {print $4}')
required_kib=$((data_kib * 2 + 1048576))
if [[ -n "$reuse_backup" ]]; then required_kib=524288; fi
if (( free_kib < required_kib )); then
  printf '%s\n' 'Недостаточно места для резервной копии и запаса для приложения. Рабочий контейнер продолжает работать.'
  exit 2
fi
cp -p .env "$backup/.env"
git -C "$stage" diff --cached --name-only "$snapshot" > "$backup/paths"
mkdir -p "$backup/source"
while IFS= read -r file; do
  if [[ -f "$file" ]]; then cp -p --parents "$file" "$backup/source"; fi
done < "$backup/paths"
printf '%s\n' "$live_head" > "$backup/git-head"
printf 'services:\n  app:\n    image: %s\n' "$old_image" > "$backup/rollback.yml"
printf 'services:\n  app:\n    image: %s\n' "$new_image" > "$backup/release.yml"
# Согласованная копия SQLite и копии загруженных файлов.
docker compose exec -T app node -e '
  const {DatabaseSync} = require("node:sqlite");
  const db = new DatabaseSync("/data/igrodrom.db");
  db.prepare("VACUUM INTO ?").run("/tmp/playgamely-design-backup.db");
  db.close();
'
docker compose cp app:/tmp/playgamely-design-backup.db "$backup/igrodrom.db"
if [[ -n "$reuse_backup" ]]; then
  ln "$reuse_backup/data.tgz" "$backup/data.tgz"
else
  docker compose exec -T app tar -czf - --exclude=igrodrom.db --exclude=igrodrom.db-shm --exclude=igrodrom.db-wal -C /data . > "$backup/data.tgz"
fi
[[ -s "$backup/igrodrom.db" && -s "$backup/data.tgz" ]]
[[ "$(git rev-parse HEAD)" == "$live_head" ]]
rollback=true
docker compose -f docker-compose.yml -f "$backup/release.yml" up -d --no-deps --no-build --force-recreate app
curl --retry 10 --retry-delay 2 --retry-all-errors --max-time 8 -fsS https://playgamely.ru/healthz >/dev/null
curl -fsS --max-time 15 https://playgamely.ru/ > "$backup/check-home.html"
grep -q 'festive.css' "$backup/check-home.html"
curl -fsS --max-time 15 https://playgamely.ru/portal-design.css > "$backup/check-portal.css"
cmp "$backup/check-portal.css" "$stage/public/portal-design.css"
curl -fsS --max-time 15 "https://playgamely.ru/play/3c852adb8e21d886/js/game.js?release=${release:0:12}" > "$backup/check-perekup.js"
cmp "$backup/check-perekup.js" "$stage/public/releases/perekup/js/game.js"
curl -fsS --max-time 15 "https://playgamely.ru/play/465a35d9aae15df1/?release=${release:0:12}" > "$backup/check-ballsort.html"
grep -q 'Зимний сезон' "$backup/check-ballsort.html"
# Сохраняем только файлы релиза, сохраняя правки VPS для будущих сборок.
while IFS= read -r file; do
  if [[ -f "$backup/source/$file" ]]; then
    cmp "$file" "$backup/source/$file"
  elif [[ -e "$file" ]]; then
    printf 'Файл %s появился во время сборки\n' "$file"
    exit 2
  fi
done < "$backup/paths"
publish_started=true
while IFS= read -r file; do
  mkdir -p "$(dirname "$file")"
  cp -p "$stage/$file" "$file"
done < "$backup/paths"
project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$(docker compose ps -q app)")
if [[ -n "$project" ]]; then docker tag "$new_image" "$project-app:latest"; fi
rollback=false
publish_started=false
printf '\nВыложено на https://playgamely.ru/\nРезервная копия: %s\n' "$backup"
