-- name: GatewayByTokenHash :one
SELECT id FROM gateways WHERE token_hash = $1;

-- name: RecordGatewayHeartbeat :exec
UPDATE gateways SET firmware_version = $2, last_uptime_ms = $3, last_seen_at = $4 WHERE id = $1;

-- name: RecordBraceletSighting :batchexec
UPDATE bracelets SET
    battery = CASE WHEN last_seen_at IS NULL OR last_seen_at < @seen_at THEN coalesce(sqlc.narg('battery'), battery) ELSE battery END,
    last_seen_at = greatest(last_seen_at, @seen_at),
    counter = greatest(counter, @counter)
WHERE id = @id;

-- name: InsertSightings :copyfrom
INSERT INTO sightings (gateway_id, bracelet_id, rssi_mean, rssi_max, count, seen_at) VALUES ($1, $2, $3, $4, $5, $6);
