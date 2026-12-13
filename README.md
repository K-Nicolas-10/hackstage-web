# BPConnect

[![CI](https://github.com/K-Nicolas-10/hackstage-web/actions/workflows/ci.yml/badge.svg)](https://github.com/K-Nicolas-10/hackstage-web/actions/workflows/ci.yml)

BPConnect is a festival operations dashboard. The Go server embeds the React app and serves the ConnectRPC API. PostgreSQL stores the site and tracking data.

One wristband serves two audiences. Organizers get a live crowd map, replay and analytics. Attendees who opt in get a personal **Festival Wrapped** story after the event.

[AI.md](AI.md) says which parts of this project AI made.

```text
bracelet ──BLE advert (4 Hz)──▶ gateway ──HTTP POST (1 Hz)──▶ BPConnect server ──▶ dashboard + Wrapped
```

| Part | Hardware | Source |
| --- | --- | --- |
| Bracelet firmware | ESP32-C6 + MPU-6500 | [`firmware/bracelet`](firmware/bracelet) · [K-Nicolas-10/festival-smart-bracelet](https://github.com/K-Nicolas-10/festival-smart-bracelet) |
| Gateway firmware | ESP32 (ESP-WROOM-32) | [`firmware/gateway`](firmware/gateway) · [K-Nicolas-10/gateway](https://github.com/K-Nicolas-10/gateway) |
| Server, dashboard, Wrapped | Go, PostgreSQL, React | this repository |

The wire contract shared by all three is in [docs/FIRMWARE.md](docs/FIRMWARE.md). [docs/BENCH.md](docs/BENCH.md) walks through a hardware bench test.

![Live map: zone counts, gateway coverage, live sets and arrival warnings](docs/images/dashboard-02-live.jpg)

| Replay with heatmap | Analytics |
| --- | --- |
| ![Replay of eight hours with the density heatmap and incident markers](docs/images/dashboard-03-replay.jpg) | ![Hourly footfall, crowd flow and zone performance](docs/images/dashboard-04-analytics.jpg) |

![Organizer intelligence: live set rankings and the night in review](docs/images/dashboard-05-intelligence.jpg)

<p align="center"><img src="docs/images/wrapped-story.jpg" alt="Festival Wrapped story on a phone: minutes of live music, top stage, top three artists and the merch slide" width="820"></p>

Attendees reach a merch shop from the end of their story. It sells tees with their own night printed on the back and a poster of their route between stages.

| Merch shop | Bag |
| --- | --- |
| ![Featured tee matched to the attendee's festival type, with sizes](docs/images/shop-desktop-feature.jpg) | ![Bag with two tees and the Your Road poster](docs/images/shop-desktop-bag.jpg) |

Screenshots come from `make demo`: simulated data for 100 bracelets and nine gateways. [docs/images](docs/images/README.md) has every page and every Wrapped slide.

## Event privacy

The server defaults to `APP_MODE=EVENT`. Use a fresh migrated database for each festival. Event mode refuses legacy tracking history. The first server start or provisioning command binds the database to its mode. Keep the simulator on a separate database. Run one server per event.

1. Open **Setup → Bracelet handout** as an admin. Confirm the event end in local time. This schedules permanent retirement of all bracelet keys, including unused stock. You cannot change the time.
2. Generate keys or import the manufacturer's keys using the [bracelet CLI](#bracelets). Imported devices appear automatically after a matching gateway report. First contact leaves participation pending.
3. At handout, match the printed ID and record the attendee's explicit choice. **No tracking** and **Pending** contribute nothing. **Crowd only** enables grouped counts. **Crowd + Wrapped** also saves whole minutes per zone. Switching choices deletes any existing recap. Staff can record withdrawal here.

Live and replay maps show grouped counts in 20 m cells. Counts round down to multiples of five. A hidden count can mean zero through four people. Hourly analytics require five distinct bracelets per zone or flow. The dashboard measures participating devices only. Capacity notices use these approximate counts, so use independent attendance controls.

See [ADR 0009](docs/adr/0009-event-privacy.md) for retention, restart behavior and limits. The detailed replay and analytics described below apply to the simulator.

## Live demo

Run `make demo` with Go, Node.js, pnpm and Docker installed. The command builds the app, creates a temporary PostgreSQL container, and starts the server and simulator. Open [localhost:8181/live](http://localhost:8181/live) and use `admin@demo.local` or `viewer@demo.local` with the password printed in the terminal. Use `make demo DEMO_PORT=8182` to change the port.

The simulator sends 100 bracelets through nine gateways. Zone counts start after ten seconds of stable readings. Presentation mode hides navigation and expands the map. Stop with Ctrl+C to remove the demo database and simulator keys. Each run starts fresh.

The demo uses last year's map. The scale of 0.15 m per pixel, zone names, boundaries, capacities and gateway positions are illustrative. In Setup, upload a map, select two points a known distance apart, then save the distance before placing equipment. Changing scale keeps stored coordinates in metres. The live engine reads edits each tick. The simulator loads its layout at startup.

## Replay and density

Open **Replay** to scrub eight hours of history in the festival time zone. The bars show peak tracked bracelet counts for each interval. Click or drag the timeline to seek, or use the arrow keys on the slider to step ten seconds. Play at 1×, 10×, 30×, 60× or 100×. Use the date arrows for older recordings and refresh for new data.

Switch between **Dots** and **Heatmap** on either map. The heatmap adds nearby bracelet signals with a four-metre Gaussian spread. Its colours show relative concentration. Zone labels show recorded counts against current capacities. Replay uses the current map and boundaries. It omits gateway health because the database only stores the latest status.

`make demo` seeds eight hours of arrivals, changing stage audiences and departures before live tracking starts. To seed a separate simulator database, run the following after provisioning and before starting live simulation.

```sh
make simulate ARGS="seed -hours 8 -seed 42"
```

Use the same `-scenario` and `-secrets` arguments as provisioning or add `-site` for the configured database map. Seeding writes synthetic positions every ten seconds and closed zone visits in one transaction. It rejects mismatched bracelet keys and overlapping history. The seed controls movement. The recording ends at the most recent ten-second boundary.

## Analytics and live notices

Open **Analytics** for a rolling hour, eight hours, 24 hours or seven days. The arrows move to adjacent windows. The latest report refreshes every 30 seconds. Select a chart legend item to isolate a zone, or filter the Sankey by departure zone. Hover or focus a ribbon for the exact transition count.

Entries count visits starting in the window. Unique visitors count distinct bracelets. The charts use the site's local hours and days. Median and 90th percentile dwell use completed visits. A transition counts when the next visit starts in a different zone within five minutes of departure. Its destination entry determines the reporting window.

The bell on **Live map** shows capacity alerts, rapid arrivals and offline gateways. Select a notice to inspect its zone or gateway.

- A capacity alert opens at 80% and escalates at 100%. It keeps its highest severity until occupancy stays below 70% for 60 seconds or an admin removes the capacity.
- A rapid arrival notice means occupancy rose by at least five people and at least 20% of capacity over the last minute.
- A gateway appears offline after 15 seconds without a report.

Only capacity alerts appear in the incident timeline. The report lists up to 500 incidents overlapping the selected window, including peak occupancy and capacity at opening. Select **Replay** on an incident to open the recording at that time. The demo seeds past incidents and closes remaining simulated alerts at the end of the recording.

## Quick start

```sh
cp .env.example .env
make db-up          # Postgres 18 in Docker, host port $POSTGRES_PORT (5433)
make migrate-up
make accounts ARGS="create me@example.com admin"
make web-build
make run
```

Visit [localhost:8080](http://localhost:8080). For frontend development run `cd web && pnpm dev` alongside the server. Vite+ proxies RPCs and map requests to localhost:8080. Use `make build` for the embedded production binary. Run `make generate` after editing protobufs or SQL.

## Private access

Only operators with database access can manage accounts. Create and reset prompt twice without echoing the password (12–1024 bytes). Passwords are hashed with Argon2id (RFC 9106 parameters: 64 MiB, 3 passes, 4 lanes). Emails are case-insensitive.

```sh
make accounts ARGS="list"
make accounts ARGS="create guest@example.com viewer"
make accounts ARGS="role guest@example.com admin"
make accounts ARGS="reset guest@example.com"
make accounts ARGS="disable guest@example.com"
make accounts ARGS="enable guest@example.com"
```

POST JSON to `/hackstage.v1.AuthService/Login` with `email` and `password`. The response includes `user.email` and `user.role`. Send the returned Secure, HttpOnly, SameSite=Strict cookie on subsequent requests. Use HTTPS in production and preserve the original Host at the proxy. Rate-limit login at the proxy.

POST `{}` to `/hackstage.v1.AuthService/CurrentUser` or `/hackstage.v1.AuthService/Logout`. Sessions expire seven days after login. Logout ends one session. Any CLI account update ends all sessions for that account.

Both roles can call `/hackstage.v1.PingService/Ping` with `{"message":"hello"}` and stream `/hackstage.v1.LiveService/Watch`. Both roles can read the site with `SiteService.GetSite` and fetch `GET /map/image`. The remaining site RPCs and `PUT /map/image` require admin access. [site.proto](proto/hackstage/v1/site.proto) defines the setup API.

## Gateways

Start with the [standalone firmware handoff](docs/FIRMWARE.md) for both devices, known BLE packets and a working gateway request. To run real hardware against a laptop on the same network, follow the [bench runbook](docs/BENCH.md).

BLE gateways POST sighting batches to `/hackstage.v1.IngestService/ReportSightings` with `Authorization: Bearer <token>`. [`ingest.proto`](proto/hackstage/v1/ingest.proto) is the firmware contract. A gateway token works only for ingest. The database stores only its SHA-256 hash.

```sh
make gateways ARGS="create gw-main-1 120 45"   # prints the token once; X and Y in metres
make gateways ARGS="list"
make gateways ARGS="place gw-main-1 118 47"
make gateways ARGS="rotate gw-main-1"           # prints a new token; the old one stops working
make gateways ARGS="delete gw-main-1"           # also deletes its sightings
```

## Bracelets

Bracelets advertise a rotating tag instead of their ID ([ADR 0008](docs/adr/0008-rotating-bracelet-tags.md)). Ingest drops tags of unregistered bracelets. A new bracelet resolves within about 5 s of its first sighting.

```sh
make -s bracelets ARGS="import" < factory-keys.txt > labels.csv
make -s bracelets ARGS="create 100" > keys.csv   # id,key per bracelet; flash each key with counter 0
make bracelets ARGS="list"
make bracelets ARGS="rekey 42"                # new key, counter 0; reflash the bracelet
make bracelets ARGS="advert 42"               # print its advertisement bytes, to stand in with a phone or test board
```

Import up to 10,000 unique keys in one transaction. Supply one 32-digit hex key per line, without a header. The output pairs each input line number with its bracelet ID for labeling. Duplicate or malformed keys cancel the import. Factory devices must start within the resolver window of counters 0 through 1024. Unknown tags cannot supply a missing secret.

Protect key files, database access and backups. The resolver needs the original key. Retiring a key in PostgreSQL cannot delete copies outside the database. Rekeying clears participation and recap data.

## Simulator

For standalone simulation set `APP_MODE=DEMO` in the simulator and server environments before provisioning a fresh database. `make demo` handles this automatically.

The simulator walks bracelets between zones and posts batches through the real ingest API. It reads a scenario file. The default is [`internal/simulate/demo.json`](internal/simulate/demo.json): 5 gateways, 6 zones, 100 bracelets.

```sh
make simulate ARGS="provision"   # registers gateways and bracelets, writes .simulate-secrets.json; -bracelets N
make run                         # in another terminal
make simulate ARGS="live"        # flags: -scenario FILE, -url URL, -rotate 15m, -seed N
```

`provision` replaces the tokens of the scenario gateways. Do not reuse the ID of a real gateway in a scenario. A second `provision` rekeys the bracelets in the secrets file instead of creating new ones.

## Firmware

`firmware/bracelet` and `firmware/gateway` hold the device firmware, so the whole system can be read here. Each is a Rust project with its own README, toolchain and tests. Go and the web build ignore them. Their upstream repositories stay the source of truth. Pull their latest `main` with:

```sh
git subtree pull --prefix firmware/bracelet https://github.com/K-Nicolas-10/festival-smart-bracelet.git main --squash
git subtree pull --prefix firmware/gateway https://github.com/K-Nicolas-10/gateway.git main --squash
```

## Amp orbs

Orb setup installs the Go version from `go.mod`, downloads dependencies, and prepares a local PostgreSQL cluster. Run `amp orb services ensure` to start PostgreSQL and the API, apply migrations, and print the API portal URL. Orbs use the system PostgreSQL package on port 5433 instead of the Docker Compose container. Use `amp orb service restart api` after changing the server code.

## Layout

| Path | Contents |
| --- | --- |
| `cmd/server` | Entry point: config, logging, DB pool, HTTP server, graceful shutdown |
| `cmd/accounts` | Operator CLI for dashboard accounts |
| `cmd/gateways` | Operator CLI for gateways and their tokens |
| `cmd/bracelets` | Operator CLI for bracelets and their keys |
| `cmd/simulate` | Bracelet and gateway simulator |
| `internal/auth` | Login, sessions, gateway tokens, role interceptor, Argon2id password hashing |
| `internal/beacon` | Rotating bracelet tags (firmware contract) |
| `internal/engine` | Positioning, zone visits, and positions; runs once per second in the server |
| `internal/config` | Env config (`caarlos0/env`) |
| `internal/database` | pgx pool and sqlc output; queries in `queries/` |
| `internal/geo` | Points and polygons in site metres |
| `internal/ingest` | `IngestService`: validates batches, resolves tags, stores sightings |
| `internal/gen` | Generated protobuf and Connect code |
| `internal/alerts` | Capacity thresholds shared by the engine and simulator |
| `internal/analytics` | Aggregate report for visits, zone transitions and incidents |
| `internal/history` | Recorded range, sampled positions and attendance for replay |
| `internal/live` | `LiveService.Watch`: fans engine snapshots out to streams |
| `internal/ping` | Example `PingService` handler |
| `web/` | Vite+, React, TanStack Router, Query and Form, shadcn/ui, Hugeicons and Connect-ES |
| `internal/site` | Site configuration, map image, zones and gateways |
| `internal/simulate` | Simulator scenario, bracelet movement, RSSI model |
| `proto` | Protobuf sources (buf module) |
| `migrations` | goose SQL migrations, also the sqlc schema |
| `tools/go.mod` | buf, sqlc and goose, isolated from app dependencies |
| `docs` | [Spec](docs/SPEC.md) and [ADRs](docs/adr/) for festival tracking |
| `firmware/bracelet` | Bracelet firmware (Rust, ESP32-C6), a `git subtree` of [festival-smart-bracelet](https://github.com/K-Nicolas-10/festival-smart-bracelet) |
| `firmware/gateway` | Gateway firmware (Rust, ESP32), a `git subtree` of [gateway](https://github.com/K-Nicolas-10/gateway) |

## Commands

| Command | Does |
| --- | --- |
| `make generate` | `buf generate` and `sqlc generate` |
| `make lint` | `buf lint`, `sqlc vet`, `go vet` |
| `make migrate-create name=x` | New SQL migration |
| `make migrate-up` / `migrate-down` / `migrate-status` | Apply, roll back, inspect |
| `make tidy` | Tidy both modules |
| `make gateways ARGS=...` | Gateway CLI |
| `make bracelets ARGS=...` | Bracelet CLI |
| `make simulate ARGS=...` | Simulator |

The Go protoc plugins are `tool` directives in the main `go.mod`. Their versions match the runtime libraries.

Use `make simulate ARGS="live -site"` to read zones and placed gateways from an existing configured database. The simulator uses only gateways with matching tokens in its secrets file. The map dimensions and scale must cover all coordinates.

## Config

| Variable | Default |
| --- | --- |
| `DATABASE_URL` | required |
| `HTTP_ADDR` | `localhost:8080` |
| `LOG_LEVEL` | `info` |
| `HTTP_READ_HEADER_TIMEOUT` | `5s` |
| `HTTP_IDLE_TIMEOUT` | `120s` |
| `SHUTDOWN_TIMEOUT` | `15s` |

`make` loads `.env`. Outside `make`, export the variables yourself.
