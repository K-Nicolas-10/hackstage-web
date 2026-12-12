-- name: ListPerformances :many
SELECT p.id, p.zone_id, z.name AS stage, p.artist, p.starts_at, p.ends_at, p.spotify_artist_id
FROM performances p JOIN zones z ON z.id = p.zone_id
ORDER BY p.starts_at, z.name;

-- name: ClearPerformances :exec
DELETE FROM performances;

-- name: InsertPerformance :exec
INSERT INTO performances (zone_id, artist, starts_at, ends_at, spotify_artist_id) VALUES ($1, $2, $3, $4, $5);

-- name: AddRecapSetMinutes :exec
INSERT INTO recap_sets (bracelet_id, performance_id, minutes, energy)
SELECT b.id, p.id, 1, @energy::int
FROM bracelets b JOIN performances p ON p.zone_id = @zone_id::bigint AND p.starts_at <= @at::timestamptz AND p.ends_at > @at::timestamptz
WHERE b.id = @bracelet_id AND b.participation = 'wrapped' AND b.decided_at = @decision
ON CONFLICT (bracelet_id, performance_id) DO UPDATE SET
    minutes = recap_sets.minutes + excluded.minutes,
    energy = recap_sets.energy + excluded.energy;

-- name: ClaimedBracelet :one
SELECT id, participation FROM bracelets WHERE claim_code = $1 AND key IS NOT NULL;

-- name: AssignClaimCode :exec
UPDATE bracelets SET claim_code = $2 WHERE id = $1 AND claim_code IS NULL;

-- name: RecapZones :many
SELECT z.name, z.kind, r.minutes, (r.energy / greatest(r.minutes, 1))::int AS energy, r.energetic_minutes FROM recap_totals r JOIN zones z ON z.id = r.zone_id
WHERE r.bracelet_id = $1 ORDER BY r.minutes DESC;

-- name: RecapSets :many
SELECT p.artist, z.name AS stage, p.starts_at, p.ends_at, r.minutes, p.spotify_artist_id,
    (r.energy / greatest(r.minutes, 1))::int AS energy
FROM recap_sets r JOIN performances p ON p.id = r.performance_id JOIN zones z ON z.id = p.zone_id
WHERE r.bracelet_id = $1 ORDER BY p.starts_at;

-- name: VisitZones :many
SELECT z.name, z.kind, (sum(extract(epoch FROM coalesce(v.left_at, now()) - v.entered_at)) / 60)::int AS minutes,
    0::int AS energy, 0::int AS energetic_minutes
FROM zone_visits v JOIN zones z ON z.id = v.zone_id
WHERE v.bracelet_id = $1 GROUP BY z.id ORDER BY minutes DESC;

-- name: VisitSets :many
SELECT p.artist, z.name AS stage, p.starts_at, p.ends_at,
    (sum(extract(epoch FROM least(coalesce(v.left_at, now()), p.ends_at) - greatest(v.entered_at, p.starts_at))) / 60)::int AS minutes,
    p.spotify_artist_id, 0::int AS energy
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

-- name: RecapEnergySlots :many
SELECT r.slot_at, z.name AS stage, r.energy, r.minutes
FROM recap_energy r JOIN zones z ON z.id = r.zone_id
WHERE r.bracelet_id = $1 AND r.minutes > 0 ORDER BY r.slot_at;

-- name: VisitEnergySlots :many
-- VisitEnergySlots cuts simulated visits into the five-minute slots that event mode records.
SELECT s.slot_at::timestamptz AS slot_at, z.name AS stage,
    (extract(epoch FROM least(coalesce(v.left_at, now()), s.slot_at + interval '5 minutes') - greatest(v.entered_at, s.slot_at)) / 60)::int AS minutes
FROM zone_visits v JOIN zones z ON z.id = v.zone_id
CROSS JOIN LATERAL generate_series(date_bin('5 minutes', v.entered_at, timestamptz '2000-01-01 00:00:00+00'), coalesce(v.left_at, now()), interval '5 minutes') AS s(slot_at)
WHERE v.bracelet_id = $1 ORDER BY s.slot_at;
