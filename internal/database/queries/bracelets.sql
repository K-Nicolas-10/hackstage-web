-- name: CreateBracelet :one
INSERT INTO bracelets (key) VALUES ($1) RETURNING id;

-- name: RekeyBracelet :execrows
UPDATE bracelets SET key = $2, counter = 0, staged=false, detected=false, participation='pending', decided_at=NULL, battery=NULL,last_seen_at=NULL WHERE id = $1;

-- name: ListBracelets :many
SELECT id, counter, battery, last_seen_at, claim_code IS NOT NULL AS claimed FROM bracelets WHERE NOT staged ORDER BY id;

-- name: BraceletKeys :many
SELECT id, key, counter FROM bracelets WHERE key IS NOT NULL AND participation <> 'off';

-- name: GetBraceletKey :one
SELECT key, counter FROM bracelets WHERE id = $1 AND key IS NOT NULL;
