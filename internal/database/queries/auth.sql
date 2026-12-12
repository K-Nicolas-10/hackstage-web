-- name: CreateAccount :exec
INSERT INTO accounts (email, password_hash, role) VALUES ($1, $2, $3);

-- name: ListAccounts :many
SELECT email, role, enabled FROM accounts ORDER BY email;

-- name: UpdateAccount :execrows
UPDATE accounts SET password_hash = coalesce(sqlc.narg('password_hash'), password_hash),
    role = coalesce(sqlc.narg('role'), role), enabled = coalesce(sqlc.narg('enabled'), enabled),
    revision = revision + 1 WHERE email = $1;

-- name: GetAccount :one
SELECT * FROM accounts WHERE email = $1 AND enabled;

-- name: CreateSession :exec
WITH expired AS (DELETE FROM sessions WHERE expires_at <= now())
INSERT INTO sessions (token_hash, email, revision, expires_at) VALUES ($1, $2, $3, $4);

-- name: SessionUser :one
SELECT accounts.email, role FROM sessions JOIN accounts USING (email, revision)
WHERE token_hash = $1 AND expires_at > now() AND enabled;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = $1;
