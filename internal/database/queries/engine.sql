-- name: RecentSightings :many
SELECT gateway_id, bracelet_id, rssi_mean, seen_at FROM sightings WHERE seen_at > $1;

-- name: EngineGateways :many
SELECT id, x_m, y_m, rssi_1m, path_loss_n, zone_id, firmware_version, last_seen_at, last_uptime_ms FROM gateways ORDER BY id;

-- name: ListZones :many
SELECT id, name, kind, color, polygon, capacity FROM zones ORDER BY id;

-- name: OpenZoneVisits :many
SELECT v.bracelet_id, v.zone_id, v.entered_at, b.last_seen_at
FROM zone_visits v JOIN bracelets b ON b.id = v.bracelet_id
WHERE v.left_at IS NULL;

-- name: OpenZoneVisit :exec
INSERT INTO zone_visits (bracelet_id, zone_id, entered_at) VALUES ($1, $2, $3);

-- name: CloseZoneVisit :exec
UPDATE zone_visits SET left_at = greatest(entered_at, @left_at::timestamptz) WHERE bracelet_id = $1 AND left_at IS NULL;

-- name: InsertPositions :copyfrom
INSERT INTO positions (bracelet_id, at, x_m, y_m, radius_m, zone_id) VALUES ($1, $2, $3, $4, $5, $6);
