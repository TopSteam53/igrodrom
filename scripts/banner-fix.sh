#!/usr/bin/env bash
set -euo pipefail
cd /opt/igrodrom
app=$(docker compose -f docker-compose.yml ps -q app)
test -n "$app"
project=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$app")
base=$(docker inspect -f '{{.Image}}' "$app")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
for f in fir-v4.svg collection-v4.css; do
  curl -fsSL --retry 2 --max-time 30 "https://raw.githubusercontent.com/TopSteam53/igrodrom/f630ef6da0796ed821fa299fd90bd6abf23feba1/public/$f" -o "$f"
  chmod 644 "$f"
done
cat > checks <<'END'
c3dc9b874fc3408bd303b75f77fc955cb23bb507f23434cecfa953c60857d7aa  fir-v4.svg
68aee675a7bdc49d75f6012132a6d385bb33175d4ef32afb5cb5611eb44e8d88  collection-v4.css
END
sha256sum -c checks
docker exec "$app" grep -q fir-v4.svg /app/public/collection-v4.js
tag="playgamely-banner:$(date +%s)"
docker tag "$base" "$tag-base"
printf 'FROM %s\nCOPY fir-v4.svg collection-v4.css /app/public/\n' "$tag-base" > Dockerfile
docker build -q -t "$tag" .
docker run --rm --network none --entrypoint sh "$tag" -ec 'test -r /app/public/fir-v4.svg && test -r /app/public/collection-v4.css'
for f in fir-v4.svg collection-v4.css; do
  docker cp "$f" "$app:/app/public/$f"
  curl -fsSL --max-time 15 "https://playgamely.ru/$f?check=$tag" | cmp - "$f"
done
docker tag "$tag" "$project-app:latest"
echo 'OK https://playgamely.ru/'
