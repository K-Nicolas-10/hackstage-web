#!/usr/bin/env bash
# Runs an EVENT-mode server for real hardware on its own database.
# The first run issues two gateway tokens, one bracelet key and an admin account.
# Later runs reuse them. Pass "reset" to delete the database and issue new ones.
set -euo pipefail
cd "$(dirname "$0")/.."

port=${DEVICES_PORT:-8282}
container=hackstage-devices-db
volume=hackstage-devices-data
state=.devices
admin_email=${ADMIN_EMAIL:-admin@hackstage.local}

if [[ ${1:-} == reset ]]; then
  docker rm -fv "$container" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  rm -rf "$state"
  echo "Device demo reset."
  exit 0
fi

if ! docker container inspect "$container" >/dev/null 2>&1; then
  docker run -d --name "$container" -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=devices \
    -v "$volume":/var/lib/postgresql postgres:18-alpine >/dev/null
elif [[ $(docker container inspect -f '{{.State.Running}}' "$container") != true ]]; then
  docker start "$container" >/dev/null
fi
for _ in {1..60}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then break; fi
  sleep 0.5
done
db_port=$(docker port "$container" 5432/tcp | head -1 | cut -d: -f2)

export APP_MODE=EVENT
export DATABASE_URL="postgres://postgres:devices@127.0.0.1:$db_port/postgres?sslmode=disable"
export HTTP_ADDR="0.0.0.0:$port"

if ! out=$(make migrate-up DATABASE_URL="$DATABASE_URL" 2>&1); then
  echo "$out" >&2
  exit 1
fi

if [[ ! -f $state/credentials.txt ]]; then
  if [[ -n $(bin/gateways list | tail -n +2) ]]; then
    echo "Database has devices but $state/credentials.txt is missing. Run: $0 reset" >&2
    exit 1
  fi
  mkdir -p "$state"
  chmod 700 "$state"
  admin_password=${ADMIN_PASSWORD:-$(openssl rand -base64 18)}
  printf '%s\n' "$admin_password" | bin/accounts create "$admin_email" admin
  gw1=$(bin/gateways create gw-1 2>/dev/null)
  gw2=$(bin/gateways create gw-2 2>/dev/null)
  bracelet=$(bin/bracelets create 1 2>/dev/null | tail -1)
  lan_ip=$(ipconfig getifaddr en0 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo HOST_IP)
  umask 077
  cat >"$state/credentials.txt" <<EOF
Dashboard   http://localhost:$port
Admin       $admin_email / $admin_password

Gateway gw-1
  GATEWAY_TOKEN=$gw1 SERVER_ADDR=$lan_ip:$port
Gateway gw-2
  GATEWAY_TOKEN=$gw2 SERVER_ADDR=$lan_ip:$port
Bracelet ${bracelet%%,*}
  BRACELET_KEY=${bracelet#*,}

Flash a gateway (set WIFI_SSID and WIFI_PASSWORD too):
  cd firmware/gateway && WIFI_SSID=... WIFI_PASSWORD=... GATEWAY_TOKEN=... SERVER_ADDR=$lan_ip:$port cargo run --release
Flash the bracelet with its counter at 0:
  cd firmware/bracelet && BRACELET_KEY=... cargo run --release

Then in the dashboard: Setup -> upload a map, place gw-1 and gw-2, draw zones.
Setup -> Bracelet handout: confirm the event end, then set the bracelet to Crowd or Crowd + Wrapped.
EOF
fi

cat "$state/credentials.txt"
echo
exec bin/server
