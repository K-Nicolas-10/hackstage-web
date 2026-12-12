-- name: CreateGateway :exec
INSERT INTO gateways (id, token_hash, x_m, y_m) VALUES ($1, $2, $3, $4);

-- name: ProvisionGateway :exec
INSERT INTO gateways (id, token_hash, x_m, y_m, rssi_1m, path_loss_n) VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (id) DO UPDATE SET token_hash = excluded.token_hash, x_m = excluded.x_m, y_m = excluded.y_m,
    rssi_1m = excluded.rssi_1m, path_loss_n = excluded.path_loss_n;

-- name: ListGateways :many
SELECT id, x_m, y_m, firmware_version, last_seen_at, last_uptime_ms FROM gateways ORDER BY id;

-- name: SetGatewayToken :execrows
UPDATE gateways SET token_hash = $2 WHERE id = $1;

-- name: PlaceGateway :execrows
UPDATE gateways SET x_m = $2, y_m = $3 WHERE id = $1;

-- name: DeleteGateway :execrows
DELETE FROM gateways WHERE id = $1;
