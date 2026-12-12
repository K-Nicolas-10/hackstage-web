-- name: GatewayByTokenHash :one
SELECT id FROM gateways WHERE token_hash = $1;

-- name: RecordGatewayHeartbeat :exec
UPDATE gateways SET firmware_version = $2, last_uptime_ms = $3, last_seen_at = $4 WHERE id = $1;

-- name: UpsertBracelets :exec
INSERT INTO bracelets (id, battery, last_seen_at)
SELECT unnest(@ids::bigint[]), unnest(@batteries::smallint[]), unnest(@seen_at::timestamptz[])
ON CONFLICT (id) DO UPDATE SET battery = excluded.battery, last_seen_at = excluded.last_seen_at
WHERE bracelets.last_seen_at IS NULL OR bracelets.last_seen_at < excluded.last_seen_at;

-- name: InsertSightings :copyfrom
INSERT INTO sightings (gateway_id, bracelet_id, rssi_mean, rssi_max, count, seen_at) VALUES ($1, $2, $3, $4, $5, $6);
