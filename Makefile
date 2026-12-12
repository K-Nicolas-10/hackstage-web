-include .env
export

# buf, sqlc and goose live in tools/go.mod. Their dependencies stay out of the app module.
TOOL := go tool -modfile=tools/go.mod
GOOSE := GOOSE_DRIVER=postgres GOOSE_DBSTRING="$(DATABASE_URL)" GOOSE_MIGRATION_DIR=migrations $(TOOL) goose

.PHONY: generate proto sqlc lint build run test tidy db-up db-down migrate-up migrate-down migrate-status migrate-create

generate: proto sqlc

proto:
	$(TOOL) buf generate

sqlc:
	$(TOOL) sqlc generate

lint:
	$(TOOL) buf lint
	$(TOOL) sqlc vet
	go vet ./...

build:
	go build -o bin/server ./cmd/server

run:
	go run ./cmd/server

.PHONY: accounts
accounts:
	go run ./cmd/accounts $$ARGS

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
