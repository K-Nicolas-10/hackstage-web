# Bench setup: real gateway and bracelet on a LAN

This runbook connects one ESP32 gateway and one ESP32-C6 bracelet to a server on a laptop. The firmware runs on another machine on the same network. It records what worked on the first bench run. The packet format is in [FIRMWARE.md](FIRMWARE.md).

Firmware repositories:

- Gateway: <https://github.com/K-Nicolas-10/gateway>
- Bracelet: <https://github.com/K-Nicolas-10/festival-smart-bracelet>

## 1. Fresh event database

Event mode refuses a database with simulator history. Create a separate database in the compose Postgres and migrate it.

```sh
make db-up
docker exec hackstage-web-postgres-1 createdb -U hackstage hackstage_event
export APP_MODE=EVENT
export DATABASE_URL="postgres://hackstage:hackstage@localhost:5433/hackstage_event?sslmode=disable"
GOOSE_DRIVER=postgres GOOSE_DBSTRING="$DATABASE_URL" GOOSE_MIGRATION_DIR=migrations \
  go tool -modfile=tools/go.mod goose up
make web-build
```

Keep these two exports in every terminal below. `.env` still points at the default database.

## 2. Admin account

```sh
go run ./cmd/accounts create admin@event.local admin
```

The command reads the password twice from a terminal. A script without a TTY fails with `inappropriate ioctl for device`. Wrap it with `script -q /dev/null go run ./cmd/accounts …` in that case.

## 3. Gateway and bracelet credentials

```sh
go run ./cmd/gateways create gw-1 15 15   # prints the gateway token once
go run ./cmd/bracelets create 1           # prints id,key once
```

Save both outputs. The database stores only the token hash. Send both values to the firmware operator through a private channel.

## 4. Server on the LAN

The default `HTTP_ADDR` listens on localhost only. Bind every interface so the gateway can reach it.

```sh
HTTP_ADDR=0.0.0.0:8080 LOG_LEVEL=debug go run ./cmd/server
ipconfig getifaddr en0   # the address for SERVER_ADDR on macOS
```

Check from the host first. `200 OK` means the token and route work.

```sh
curl -i http://<laptop-ip>:8080/hackstage.v1.IngestService/ReportSightings \
  -H "Authorization: Bearer <gateway-token>" -H 'Content-Type: application/json' \
  --data '{"firmwareVersion":"bench-1","uptimeMs":"1","sightings":[]}'
```

DHCP can change the laptop address. The gateway then needs a rebuild with the new `SERVER_ADDR`.

## 5. Firmware builds

Gateway (ESP-WROOM-32, 2.4 GHz Wi-Fi only):

```sh
WIFI_SSID=<ssid> WIFI_PASSWORD=<password> \
SERVER_ADDR=<laptop-ip>:8080 GATEWAY_TOKEN=<gateway-token> \
cargo run --release
```

Bracelet (ESP32-C6):

```sh
espflash erase-flash
cargo clean
BRACELET_KEY=<32-hex-key> cargo run --release
```

The key compiles into the image. Run `cargo clean` after a key change, or cargo can reuse the old key. Erase flash before a new key so the counter checkpoint restarts. Never reflash the same key after an erase.

## 6. Dashboard steps

1. Sign in at `http://localhost:8080`.
2. Open **Setup → Bracelet handout**. The bracelet shows as **Detected** about 5 s after the first gateway report.
3. Schedule the event end. Crowd and Wrapped choices stay disabled until it is set. You cannot change the time later, and all keys retire then. Pick a time well after the bench.
4. Record the attendee choice for the bracelet.
5. Place the gateway in a zone under **Setup**, or seed Beach, Please! from **Demo settings**.

## Troubleshooting

### Gateway online, bracelet never detected

With `LOG_LEVEL=debug` the server logs `dropped unknown tags` for each report with an unregistered tag. The gateway works in that case. The bracelet key does not match a registered key.

To read the raw tag, log `sighting.GetTag()` in `internal/ingest/service.go` next to `unknown++`. Do not commit that change. Then test it against a key:

```sh
python3 -c '
import hmac, hashlib, struct, sys
tag, key = bytes.fromhex(sys.argv[1]), bytes.fromhex(sys.argv[2])
for c in range(200000):
    if hmac.new(key, b"HSv2" + struct.pack(">I", c), hashlib.sha256).digest()[:8] == tag:
        print("counter", c); break
else:
    print("no match")' <tag-hex> <key-hex>
```

On the first bench run no known key matched. The bracelet carried a stale key, and a clean rebuild with the right key fixed it.

### Firewall

On macOS check `/usr/libexec/ApplicationFirewall/socketfilterfw --getglobalstate`. Allow incoming connections for the server binary if it is on.

## Demo settings

**Setup → Demo settings** is admin only. Turn all of it off before a real event.

- **Show individual bracelets** draws each consenting bracelet and shows exact counts instead of groups of five. Hourly reports also drop the five-bracelet minimum.
- **Simulated crowd** creates virtual bracelets with Crowd consent and one virtual gateway (`sim-N`) per zone. Crowds follow the lineup. Turning it off deletes the virtual devices. Event mode needs a scheduled event end first. Virtual devices stay out of the handout list.
- **Seed Beach, Please!** loads the map, eight zones and the lineup, starting around now. It moves the oldest real gateway to the main stage and keeps its token. It creates `gw-1` and shows its token once when no real gateway exists. Zones outside the demo are deleted with their history.
