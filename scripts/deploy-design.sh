#!/usr/bin/env bash
# Запуск в консоли RUVDS. Сборка без остановки сайта, затем замена только контейнера app.
set -Eeuo pipefail
umask 077
cd /opt/igrodrom
base=9c70b34b7002eeafee0a177d12846700895145ed
release=${1:?Укажите хеш коммита релиза}
reuse_backup=${2:-}
original=${3:?Нужен исходный образ с РСЯ}
[[ "$original" =~ ^playgamely-rollback:[a-f0-9]{12}-[0-9]+$ ]]
docker image inspect "$original" >/dev/null
probe=''
if [[ -n "$reuse_backup" ]]; then
  [[ "$reuse_backup" =~ ^/var/backups/igrodrom/design-[0-9]{8}-[0-9]{6}$ ]]
  [[ -s "$reuse_backup/igrodrom.db" && -s "$reuse_backup/data.tgz" ]]
  gzip -t "$reuse_backup/data.tgz"
fi
[[ "$release" =~ ^[a-f0-9]{40}$ ]] || exit 2
live_head=$(git rev-parse HEAD)
free_before_kib=$(df -Pk /var/lib/docker | awk 'END {print $4}')
minimum=1572864
if [[ -n "$reuse_backup" ]]; then minimum=1048576; fi
if (( free_before_kib < minimum )); then
  printf '%s\n' 'Недостаточно места для сборки. Контейнер не переключался.'
  exit 2
fi
git fetch https://github.com/TopSteam53/igrodrom.git refs/heads/release/playgamely-design-games
git merge-base --is-ancestor "$release" FETCH_HEAD
git merge-base --is-ancestor "$base" "$release"
stage=$(mktemp -d /tmp/playgamely-design.XXXXXX)
backup="/var/backups/igrodrom/design-$(date +%Y%m%d-%H%M%S)"
rollback=false
cleanup() {
  local status=$?
  if (( status != 0 )); then echo "Проверка не прошла (код $status)."; fi
  trap - EXIT
  if [[ -n "$probe" ]]; then docker rm -v "$probe" >/dev/null || true; fi
  if "$rollback"; then
    docker compose logs --tail=30 app > "$backup/failed-app.log" 2>&1 || true
    printf '%s\n' 'Проверка после запуска не прошла. Возвращаю прежний образ.'
    docker compose -f docker-compose.yml -f "$backup/rollback.yml" up -d --no-deps --no-build --force-recreate app || true
  fi
  git worktree remove --force "$stage" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT
git worktree add --detach --no-checkout "$stage" "$live_head"
# The production app and its advertising stack were deployed independently of the VPS checkout.
probe=$(docker create --network none "$original")
for dir in public server package.json; do
  docker cp "$probe:/app/$dir" "$stage/$dir"
done
docker rm -v "$probe" >/dev/null
probe=''
printf 'FROM %s\nCOPY public /app/public\nCOPY server /app/server\n' "$original" > "$stage/Dockerfile"
grep -q 'adv.rewarded' "$stage/public/sdk/v1.js" || { echo 'В исходном образе нет рекламы за награду'; exit 2; }
grep -q 'yandex.ru/ads/system/context.js' "$stage/public/ads.js"
git -C "$stage" add -f public server Dockerfile package.json
git -C "$stage" -c user.name='PlayGamely Deploy' -c user.email=deploy@playgamely.ru \
  commit --allow-empty -m "Снимок кода VPS перед выкладкой"
echo "Проверяю совместимость оформления с исходным образом РСЯ"
if ! git diff --binary "$base" "$release" -- public server   ':!public/games/catalog.json' ':!public/home.css' ':!public/index.html' ':!public/account.html' ':!public/admin.html'   ':!public/cabinet.html' ':!public/developers.html' ':!public/games/ballsort/index.html' ':!public/games/ballsort/meta.json' ':!server/app.js'  | git -C "$stage" apply --3way; then
  printf '%s\n' 'Релиз расходится с кодом VPS. Контейнеры и рабочие файлы не менялись.'
  git -C "$stage" diff --name-only --diff-filter=U
  exit 2
fi
git show "$release:scripts/port-design.py" > "$stage/.port-design.py"
python3 "$stage/.port-design.py" "$stage" "$release"
rm -f "$stage/.port-design.py"
git -C "$stage" add public server
# Обновляем описания одной игры в локальном каталоге. Игры, добавленные на VPS, остаются.
python3 - "$stage" "$release" <<'PY_CATALOG'
import json, pathlib, subprocess, sys
root = pathlib.Path(sys.argv[1])
file = root / 'public/games/catalog.json'
data = json.loads(file.read_text())
path = 'public/games/ballsort/meta.json'
release = json.loads(subprocess.check_output(['git', 'show', sys.argv[2] + ':' + path]))
updates = {key: release[key] for key in ('description', 'how_to_play')}
meta = json.loads((root / path).read_text())
meta.update(updates)
(root / path).write_text(json.dumps(meta, ensure_ascii=False, indent=2) + '\n')
for game in data['games']:
    if game.get('id') == 'ballsort':
        game.update(updates)
file.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
PY_CATALOG
git -C "$stage" add public/games/catalog.json public/games/ballsort/meta.json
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
printf '.git\n' > "$stage/.dockerignore"
echo "Проверяю запуск и настройки Яндекса"
docker build -q -t "$new_image" "$stage"
# Only pass the public ad configuration to the isolated smoke test.
docker compose exec -T app node -e '
  for(const [k,v] of Object.entries(process.env))
    if(/^(ADS_(PROVIDER|BANNER|YANDEX_[A-Z0-9_]+)|RSYA_[A-Z0-9_]+)$/.test(k) && !/[\r\n]/.test(v)) console.log(k+"="+v)
' > "$stage/.ad-env"
docker run --rm --network none --env-file "$stage/.ad-env" --entrypoint sh "$new_image" -ec '
  unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy
  node server/index.js & server_pid=$!
  trap "kill $server_pid 2>/dev/null || true" EXIT
  for attempt in $(seq 1 30); do
    kill -0 "$server_pid"
    if wget -qO /tmp/health.json http://127.0.0.1:3000/healthz; then
      grep -q "\"ok\":true" /tmp/health.json
      wget -qO /tmp/config.json http://127.0.0.1:3000/api/config
      node -e "const a=require(\"/tmp/config.json\").ads; const y=a.yandex||{}; console.log(a.provider,a.banner,Object.keys(y).filter(k=>y[k]?.length)); if(a.provider!==\"yandex\"||![y.rewardedDesktop,y.rewardedTouch].some(Boolean)||![y.fullscreenDesktop,y.fullscreenTouch].some(Boolean))process.exit(2)"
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
# Keep original VPS checkout intact. Persist the tested image for Compose.
printf '%s\n' "$live_head" > "$backup/git-head"
printf 'services:\n  app:\n    image: %s\n' "$old_image" > "$backup/rollback.yml"
printf 'services:\n  app:\n    image: %s\n' "$new_image" > "$backup/release.yml"
# Согласованная копия SQLite и копии загруженных файлов.
db_copy=$(docker compose exec -T app node -e '
  const {DatabaseSync} = require("node:sqlite");
  const db = new DatabaseSync("/data/igrodrom.db",{readOnly:true});
  const tmp = "/tmp/playgamely-repair-" + require("node:crypto").randomUUID() + ".db";
  db.prepare("VACUUM INTO ?").run(tmp);
  console.log(tmp);
  db.close();
')
[[ $db_copy =~ ^/tmp/playgamely-repair-[a-f0-9-]+\.db$ ]]
docker compose cp "app:$db_copy" "$backup/igrodrom.db"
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
for item in home.css gamejam.js sdk/v1.js ads.js; do
  curl -fsS --max-time 10 "https://playgamely.ru/$item" | cmp - "$stage/public/$item"
done
for page in account admin cabinet developers; do
  curl -fsS --max-time 10 "https://playgamely.ru/$page" > "$backup/check-$page.html"
  grep -q 'logo pg-logo' "$backup/check-$page.html"
  grep -q 'portal-design.css' "$backup/check-$page.html"
done
curl -fsS --max-time 10 https://playgamely.ru/api/config | python3 -c 'import json,sys; a=json.load(sys.stdin)["ads"]; y=a["yandex"]; print(a["provider"],a["banner"]); sys.exit(0 if a["provider"]=="yandex" and (y.get("rewardedDesktop") or y.get("rewardedTouch")) and (y.get("fullscreenDesktop") or y.get("fullscreenTouch")) else 2)'
project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$(docker compose ps -q app)")
if [[ -n "$project" ]]; then docker tag "$new_image" "$project-app:latest"; fi
rollback=false
printf '\nВыложено на https://playgamely.ru/\nРезервная копия: %s\n' "$backup"
