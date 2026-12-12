# Hackstage web

Go API server: ConnectRPC v2 on `net/http`, Postgres via pgx and sqlc, goose migrations.

## Quick start

```sh
cp .env.example .env
make db-up          # Postgres 18 in Docker, host port $POSTGRES_PORT (5433)
make migrate-up
make accounts ARGS="create me@example.com admin"
make run
```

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

Both roles can call `/hackstage.v1.PingService/Ping` with `{"message":"hello"}` and stream `/hackstage.v1.LiveService/Watch`. New RPCs require admin access unless explicitly allowed in the auth interceptor.

## Gateways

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
make bracelets ARGS="create 100" > keys.csv   # id,key per bracelet; flash each key with counter 0
make bracelets ARGS="list"
make bracelets ARGS="rekey 42"                # new key, counter 0; reflash the bracelet
make bracelets ARGS="advert 42"               # print its advertisement bytes, to stand in with a phone or test board
```

Keys are secret. The server stores them in clear text because it computes tags from them.

## Simulator

The simulator walks bracelets between zones and posts batches through the real ingest API. It reads a scenario file. The default is [`internal/simulate/demo.json`](internal/simulate/demo.json): 5 gateways, 6 zones, 100 bracelets.

```sh
make simulate ARGS="provision"   # registers gateways and bracelets, writes .simulate-secrets.json; -bracelets N
make run                         # in another terminal
make simulate ARGS="live"        # flags: -scenario FILE, -url URL, -rotate 15m, -seed N
```

`provision` replaces the tokens of the scenario gateways. Do not reuse the ID of a real gateway in a scenario. A second `provision` rekeys the bracelets in the secrets file instead of creating new ones.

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
| `internal/live` | `LiveService.Watch`: fans engine snapshots out to streams |
| `internal/ping` | Example `PingService` handler |
| `internal/simulate` | Simulator scenario, bracelet movement, RSSI model |
| `proto` | Protobuf sources (buf module) |
| `migrations` | goose SQL migrations, also the sqlc schema |
| `tools/go.mod` | buf, sqlc and goose, isolated from app dependencies |
| `docs` | [Spec](docs/SPEC.md) and [ADRs](docs/adr/) for festival tracking |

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

The protoc plugins are `tool` directives in the main `go.mod`. Their versions match the runtime libraries.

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
