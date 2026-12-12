#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
cleanup() {
  if [[ -n ${simulator:-} ]]; then kill "$simulator" 2>/dev/null || true; fi
  if [[ -n ${server:-} ]]; then kill "$server" 2>/dev/null || true; fi
  if [[ -n ${db:-} ]]; then docker rm -fv "$db" >/dev/null 2>&1 || true; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
db=$(docker run --rm -d -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=demo postgres:18-alpine)
port=$(docker port "$db" 5432/tcp | cut -d: -f2)
export DATABASE_URL="postgres://postgres:demo@127.0.0.1:$port/postgres?sslmode=disable"
export APP_MODE=DEMO
export HTTP_ADDR="localhost:${DEMO_PORT:-8181}"
for i in {1..60}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 0.5
done
make migrate-up DATABASE_URL="$DATABASE_URL"
bin/simulate provision -scenario internal/beachplease/scenario.json -secrets "$tmp/keys"
DEMO_DATABASE_URL="$DATABASE_URL" bin/demo
bin/simulate seed -site -hours 8 -seed 42 -secrets "$tmp/keys"
bin/server &
server=$!
bin/simulate live -site -secrets "$tmp/keys" &
simulator=$!
while kill -0 "$server" && kill -0 "$simulator"; do sleep 1; done
exit 1
