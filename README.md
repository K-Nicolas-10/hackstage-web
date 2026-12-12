# Hackstage web

Go API server: ConnectRPC v2 on `net/http`, Postgres via pgx and sqlc, goose migrations.

## Quick start

```sh
cp .env.example .env
make db-up          # Postgres 18 in Docker, host port $POSTGRES_PORT (5433)
make migrate-up
make run
```

```sh
curl -H 'Content-Type: application/json' -d '{"message":"hello"}' \
  localhost:8080/hackstage.v1.PingService/Ping
```

## Amp orbs

Orb setup installs the Go version from `go.mod`, downloads dependencies, and prepares a local PostgreSQL cluster. Run `amp orb services ensure` to start PostgreSQL and the API, apply migrations, and print the API portal URL. Orbs use the system PostgreSQL package on port 5433 instead of the Docker Compose container. Use `amp orb service restart api` after changing the server code.

## Layout

| Path | Contents |
| --- | --- |
| `cmd/server` | Entry point: config, logging, DB pool, HTTP server, graceful shutdown |
| `internal/config` | Env config (`caarlos0/env`) |
| `internal/database` | pgx pool and sqlc output; queries in `queries/` |
| `internal/gen` | Generated protobuf and Connect code |
| `internal/ping` | Example `PingService` handler |
| `proto` | Protobuf sources (buf module) |
| `migrations` | goose SQL migrations, also the sqlc schema |
| `tools/go.mod` | buf, sqlc and goose, isolated from app dependencies |

## Commands

| Command | Does |
| --- | --- |
| `make generate` | `buf generate` and `sqlc generate` |
| `make lint` | `buf lint`, `sqlc vet`, `go vet` |
| `make migrate-create name=x` | New SQL migration |
| `make migrate-up` / `migrate-down` / `migrate-status` | Apply, roll back, inspect |
| `make tidy` | Tidy both modules |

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
