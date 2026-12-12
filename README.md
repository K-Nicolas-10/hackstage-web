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

Both roles can call `/hackstage.v1.PingService/Ping` with `{"message":"hello"}`. New RPCs require admin access unless explicitly allowed in the auth interceptor.

## Amp orbs

Orb setup installs the Go version from `go.mod`, downloads dependencies, and prepares a local PostgreSQL cluster. Run `amp orb services ensure` to start PostgreSQL and the API, apply migrations, and print the API portal URL. Orbs use the system PostgreSQL package on port 5433 instead of the Docker Compose container. Use `amp orb service restart api` after changing the server code.

## Layout

| Path | Contents |
| --- | --- |
| `cmd/server` | Entry point: config, logging, DB pool, HTTP server, graceful shutdown |
| `cmd/accounts` | Operator CLI for dashboard accounts |
| `internal/auth` | Login, sessions, role interceptor, Argon2id password hashing |
| `internal/config` | Env config (`caarlos0/env`) |
| `internal/database` | pgx pool and sqlc output; queries in `queries/` |
| `internal/gen` | Generated protobuf and Connect code |
| `internal/ping` | Example `PingService` handler |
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
