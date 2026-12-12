-- name: CreatePing :one
INSERT INTO pings (message)
VALUES ($1)
RETURNING *;
