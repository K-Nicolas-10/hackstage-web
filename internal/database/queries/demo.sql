-- name: GetDemoSettings :one
SELECT individuals, simulation FROM demo_settings;

-- name: SetDemoIndividuals :exec
UPDATE demo_settings SET individuals = $1;

-- name: SetDemoSimulation :exec
UPDATE demo_settings SET simulation = $1;

-- name: CreateSimulatedBracelet :one
INSERT INTO bracelets (key, simulated, detected, participation, decided_at)
VALUES ($1, true, true, @participation::text, clock_timestamp()) RETURNING id;

-- name: SimulatedBracelets :many
SELECT id, key, counter FROM bracelets WHERE simulated AND key IS NOT NULL ORDER BY id;

-- name: SaveSimulatedCounter :exec
UPDATE bracelets SET counter = greatest(counter, $2) WHERE id = $1 AND simulated;

-- name: DeleteSimulatedBracelets :exec
DELETE FROM bracelets WHERE simulated;

-- name: ProvisionSimulatedGateway :exec
INSERT INTO gateways (id, token_hash, x_m, y_m, zone_id, simulated) VALUES ($1, $2, $3, $4, $5, true)
ON CONFLICT (id) DO UPDATE SET x_m = excluded.x_m, y_m = excluded.y_m, zone_id = excluded.zone_id, simulated = true;

-- name: SimulatedGateways :many
SELECT id, x_m, y_m, rssi_1m, path_loss_n FROM gateways WHERE simulated ORDER BY id;

-- name: DeleteSimulatedGateways :exec
DELETE FROM gateways WHERE simulated;

-- name: RealGateways :many
SELECT id FROM gateways WHERE NOT simulated ORDER BY created_at, id;

-- name: DeleteZonesExcept :exec
DELETE FROM zones WHERE NOT (id = ANY(@keep::bigint[]));
