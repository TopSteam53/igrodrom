#!/usr/bin/env bash
# Запуск в консоли RUVDS. Сборка без остановки сайта, затем замена только контейнера app.
set -Eeuo pipefail
umask 077
cd /opt/igrodrom
base=9c70b34b7002eeafee0a177d12846700895145ed
release=${1:?Укажите хеш коммита релиза}
[[ "$release" =~ ^[a-f0-9]{40}$ ]] || exit 2
git diff --quiet && git diff --cached --quiet || {
  printf '%s\n' 'Есть локальные правки. Сначала нужно сверить их с релизом.'
  git status --short
  exit 2
}
live_head=$(git rev-parse HEAD)
git fetch https://github.com/TopSteam53/igrodrom.git refs/heads/release/playgamely-design-games
git merge-base --is-ancestor "$release" FETCH_HEAD && git merge-base --is-ancestor "$base" "$release"
stage=$(mktemp -d /tmp/playgamely-design.XXXXXX)
backup="/var/backups/igrodrom/design-$(date +%Y%m%d-%H%M%S)"
rollback=false
cleanup() {
  local status=$?
  trap - EXIT
  if "$rollback"; then
    printf '%s\n' 'Проверка после запуска не прошла. Возвращаю прежний образ.'
    docker compose -f docker-compose.yml -f "$backup/rollback.yml" up -d --no-deps --no-build --force-recreate app || true
  fi
  git worktree remove --force "$stage" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT
git worktree add --detach "$stage" "$live_head"
if ! git diff --binary "$base" "$release" -- public server games-src test | git -C "$stage" apply --3way; then
  printf '%s\n' 'Релиз расходится с кодом VPS. Контейнеры и рабочие файлы не менялись.'
  git -C "$stage" diff --name-only --diff-filter=U
  exit 2
fi
if git -C "$stage" diff --cached --quiet; then
  printf '%s\n' 'Эти файлы уже применены.'
  exit 0
fi
git -C "$stage" -c user.name='PlayGamely Deploy' -c user.email=deploy@playgamely.ru commit -m "PlayGamely · release $release"
stage_commit=$(git -C "$stage" rev-parse HEAD)
container=$(docker compose ps -q app)
[[ -n "$container" ]] || { printf '%s\n' 'Контейнер app не запущен'; exit 2; }
play_hash=$(docker compose exec -T app sha256sum /data/games/3c852adb8e21d886/js/game.js | cut -d' ' -f1)
[[ "$play_hash" == baf954e5ef2326425fac311de9a27bc7bd37829f70316edef80e34feefaef110 ]] || {
  printf '%s\n' 'На VPS обнаружена другая сборка «Перекупа». Нужна сверка перед обновлением.'
  exit 2
}
new_image="playgamely-design:${release:0:12}"
old_image="playgamely-rollback:${live_head:0:12}-$(date +%s)"
docker build -t "$new_image" "$stage"
docker tag "$(docker inspect --format '{{.Image}}' "$container")" "$old_image"
mkdir -p "$backup"
cp -p .env "$backup/.env"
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
docker compose exec -T app tar -czf - --exclude=igrodrom.db --exclude=igrodrom.db-shm --exclude=igrodrom.db-wal -C /data . > "$backup/data.tgz"
[[ -s "$backup/igrodrom.db" && -s "$backup/data.tgz" ]]
[[ "$(git rev-parse HEAD)" == "$live_head" ]]
rollback=true
docker compose -f docker-compose.yml -f "$backup/release.yml" up -d --no-deps --no-build --force-recreate app
curl --retry 10 --retry-delay 2 --retry-all-errors --max-time 8 -fsS https://playgamely.ru/healthz >/dev/null
curl -fsS --max-time 15 https://playgamely.ru/ > "$backup/check-home.html"
grep -q 'festive.css' "$backup/check-home.html"
curl -fsS --max-time 15 "https://playgamely.ru/play/3c852adb8e21d886/js/game.js?release=${release:0:12}" > "$backup/check-perekup.js"
cmp "$backup/check-perekup.js" "$stage/public/releases/perekup/js/game.js"
curl -fsS --max-time 15 "https://playgamely.ru/play/465a35d9aae15df1/?release=${release:0:12}" > "$backup/check-ballsort.html"
grep -q 'Зимний сезон' "$backup/check-ballsort.html"
git merge --ff-only "$stage_commit"
project=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$(docker compose ps -q app)")
if [[ -n "$project" ]]; then docker tag "$new_image" "$project-app:latest"; fi
rollback=false
printf '\nВыложено на https://playgamely.ru/\nРезервная копия: %s\n' "$backup"
