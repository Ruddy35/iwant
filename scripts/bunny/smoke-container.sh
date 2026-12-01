#!/usr/bin/env bash
set -euo pipefail

image=${1:?Expected a built IWant image}
version=${2:?Expected the release version}
commit=${3:?Expected the release commit}
prefix="iwant-smoke-$$"
db="$prefix-db"
api="$prefix-api"
cleanup() {
  docker rm -f "$api" "$db" >/dev/null 2>&1 || true
  docker network rm "$prefix" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$prefix" >/dev/null
docker run -d --name "$db" --network "$prefix" -p 127.0.0.1::8080 \
  ghcr.io/tursodatabase/libsql-server@sha256:6dd3eb276d9d3604e4a48ac4a999a2e267814732d57d7e94c04ba71482333a67 >/dev/null
db_origin="http://$(docker port "$db" 8080/tcp)"
for ((attempt=0; attempt<30; attempt++)); do
  if curl --silent --max-time 2 --output /dev/null "$db_origin"; then break; fi
  if (( attempt == 29 )); then docker logs "$db" >&2; exit 1; fi
  sleep 1
done

docker run -d --name "$api" --network "$prefix" -p 127.0.0.1::8080 \
  -e BUNNY_DATABASE_URL="http://$db:8080" -e BUNNY_DATABASE_TOKEN=fixture \
  -e TELEGRAM_BOT_TOKEN=123:fixture -e TELEGRAM_BOT_USERNAME=wishlist_qa_bot "$image" >/dev/null
origin="http://$(docker port "$api" 8080/tcp)"
for ((attempt=0; attempt<45; attempt++)); do
  if health=$(curl -fsS --max-time 2 "$origin/api/healthz" 2>/dev/null); then break; fi
  if (( attempt == 44 )); then docker logs "$api" >&2; exit 1; fi
  sleep 1
done
python3 -c 'import json,sys; d=json.loads(sys.argv[1]); assert d["ok"] is True and d["version"] == sys.argv[2] and d["commit"] == sys.argv[3]' "$health" "$version" "$commit"
[[ $(curl --silent --max-time 3 --output /dev/null --write-out '%{http_code}' "$origin/api/home") == 401 ]]
