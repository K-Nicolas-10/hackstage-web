-include .env
export

# buf, sqlc and goose live in tools/go.mod. Their dependencies stay out of the app module.
TOOL := go tool -modfile=tools/go.mod
GOOSE := GOOSE_DRIVER=postgres GOOSE_DBSTRING="$(DATABASE_URL)" GOOSE_MIGRATION_DIR=migrations $(TOOL) goose

.PHONY: generate proto sqlc lint build run accounts gateways bracelets simulate test tidy db-up db-down migrate-up migrate-down migrate-status migrate-create

generate: proto sqlc

proto: web-install
	$(TOOL) buf generate

sqlc:
	$(TOOL) sqlc generate

lint:
	$(TOOL) buf lint
	$(TOOL) sqlc vet
	go vet ./...

.PHONY: web-install web-build demo devices devices-reset

web-install:
	cd web && pnpm install --frozen-lockfile

web-build: web-install
	cd web && pnpm run build

demo: build
	go build -o bin/demo ./demo
	bash demo/start.sh

devices: build
	bash demo/devices.sh

devices-reset:
	bash demo/devices.sh reset

build: web-build
	go build -o bin/ ./cmd/...

run:
	go run ./cmd/server

accounts:
	go run ./cmd/accounts $$ARGS

gateways:
	go run ./cmd/gateways $$ARGS

bracelets:
	go run ./cmd/bracelets $$ARGS

simulate:
	go run ./cmd/simulate $$ARGS

test:
	go test ./...

tidy:
	go mod tidy
	cd tools && go mod tidy

db-up:
	docker compose up -d --wait postgres

db-down:
	docker compose down

migrate-up:
	$(GOOSE) up

migrate-down:
	$(GOOSE) down

migrate-status:
	$(GOOSE) status

migrate-create:
	@test -n "$(name)" || (echo "usage: make migrate-create name=add_users" && exit 1)
	$(GOOSE) create $(name) sql
