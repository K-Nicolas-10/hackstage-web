-- name: UpsertZone :one
INSERT INTO zones (name, kind, color, polygon, capacity) VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (name) DO UPDATE SET kind = excluded.kind, color = excluded.color, polygon = excluded.polygon,
    capacity = excluded.capacity
RETURNING id;

-- name: SetGatewayZone :exec
UPDATE gateways SET zone_id = $2 WHERE id = $1;
