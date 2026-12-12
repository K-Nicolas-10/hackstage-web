-- name: ListPerformances :many
SELECT p.id, p.zone_id, z.name AS stage, p.artist, p.starts_at, p.ends_at, p.spotify_artist_id
FROM performances p JOIN zones z ON z.id = p.zone_id
ORDER BY p.starts_at, z.name;

-- name: ClearPerformances :exec
DELETE FROM performances;

-- name: InsertPerformance :exec
INSERT INTO performances (zone_id, artist, starts_at, ends_at, spotify_artist_id) VALUES ($1, $2, $3, $4, $5);

-- name: AddRecapSetMinutes :exec
INSERT INTO recap_sets (bracelet_id, performance_id, minutes)
SELECT b.id, p.id, 1
FROM bracelets b JOIN performances p ON p.zone_id = @zone_id::bigint AND p.starts_at <= @at::timestamptz AND p.ends_at > @at::timestamptz
WHERE b.id = @bracelet_id AND b.participation = 'wrapped' AND b.decided_at = @decision
ON CONFLICT (bracelet_id, performance_id) DO UPDATE SET minutes = recap_sets.minutes + excluded.minutes;

-- name: ClaimedBracelet :one
SELECT id, participation FROM bracelets WHERE claim_code = $1 AND key IS NOT NULL;

-- name: AssignClaimCode :exec
UPDATE bracelets SET claim_code = $2 WHERE id = $1 AND claim_code IS NULL;

-- name: RecapZones :many
SELECT z.name, z.kind, r.minutes FROM recap_totals r JOIN zones z ON z.id = r.zone_id
WHERE r.bracelet_id = $1 ORDER BY r.minutes DESC;

-- name: RecapSets :many
SELECT p.artist, z.name AS stage, p.starts_at, p.ends_at, r.minutes, p.spotify_artist_id
FROM recap_sets r JOIN performances p ON p.id = r.performance_id JOIN zones z ON z.id = p.zone_id
WHERE r.bracelet_id = $1 ORDER BY p.starts_at;

-- name: VisitZones :many
SELECT z.name, z.kind, (sum(extract(epoch FROM coalesce(v.left_at, now()) - v.entered_at)) / 60)::int AS minutes
FROM zone_visits v JOIN zones z ON z.id = v.zone_id
WHERE v.bracelet_id = $1 GROUP BY z.id ORDER BY minutes DESC;

-- name: VisitSets :many
SELECT p.artist, z.name AS stage, p.starts_at, p.ends_at,
    (sum(extract(epoch FROM least(coalesce(v.left_at, now()), p.ends_at) - greatest(v.entered_at, p.starts_at))) / 60)::int AS minutes,
    p.spotify_artist_id
FROM zone_visits v
JOIN performances p ON p.zone_id = v.zone_id AND v.entered_at < p.ends_at AND coalesce(v.left_at, now()) > p.starts_at
JOIN zones z ON z.id = p.zone_id
WHERE v.bracelet_id = $1 GROUP BY p.id, z.name ORDER BY p.starts_at;

-- name: RecapZoneShare :one
SELECT count(*)::int AS attendees,
    count(*) FILTER (WHERE coalesce(t.minutes, 0) < @minutes::int)::int AS behind
FROM (SELECT DISTINCT bracelet_id FROM recap_totals) p
LEFT JOIN recap_totals t ON t.bracelet_id = p.bracelet_id AND t.zone_id = (SELECT id FROM zones WHERE name = @zone::text);

-- name: VisitZoneShare :one
WITH totals AS (
    SELECT bracelet_id,
        (sum(extract(epoch FROM coalesce(left_at, now()) - entered_at)) FILTER (WHERE zone_id = (SELECT id FROM zones WHERE name = @zone::text)) / 60)::int AS minutes
    FROM zone_visits GROUP BY bracelet_id
)
SELECT count(*)::int AS attendees,
    count(*) FILTER (WHERE coalesce(minutes, 0) < @minutes::int)::int AS behind
FROM totals;
