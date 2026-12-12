-- name: GetPolicy :one
SELECT * FROM privacy_policy;

-- name: SetEventEnd :execrows
UPDATE privacy_policy SET ends_at=$1 WHERE mode='EVENT' AND ends_at IS NULL;

-- name: Inventory :many
SELECT id, detected, participation, (key IS NULL)::boolean AS retired, coalesce(claim_code, '')::text AS claim_code FROM bracelets WHERE NOT staged AND NOT simulated ORDER BY id;

-- name: SetParticipation :execrows
UPDATE bracelets SET participation=$2, decided_at=clock_timestamp()
WHERE id=$1 AND NOT staged AND key IS NOT NULL AND participation <> $2
AND ($2='off' OR EXISTS (SELECT 1 FROM privacy_policy WHERE mode='EVENT' AND ends_at>clock_timestamp()));

-- name: ClearRecap :exec
WITH energy AS (DELETE FROM recap_energy WHERE recap_energy.bracelet_id=sqlc.arg(bracelet_id)::bigint)
DELETE FROM recap_totals WHERE recap_totals.bracelet_id=sqlc.arg(bracelet_id)::bigint;

-- name: ClearRecapSets :exec
DELETE FROM recap_sets WHERE bracelet_id=$1;

-- name: AddRecapMinutes :exec
WITH participant AS (
    SELECT id FROM bracelets WHERE id = @bracelet_id AND participation='wrapped' AND decided_at = @decision FOR UPDATE
), slot AS (
    INSERT INTO recap_energy(bracelet_id, slot_at, zone_id, energy, minutes)
    SELECT id, @slot_at::timestamptz, @zone_id::bigint, @energy::int, 1 FROM participant
    ON CONFLICT (bracelet_id, slot_at) DO UPDATE SET
        zone_id=excluded.zone_id,
        energy=recap_energy.energy+excluded.energy,
        minutes=recap_energy.minutes+1
)
INSERT INTO recap_totals(bracelet_id, zone_id, minutes, energetic_minutes, energy)
SELECT id, @zone_id::bigint, 1, @energetic::int, @energy::int FROM participant
ON CONFLICT (bracelet_id,zone_id) DO UPDATE SET
    minutes=recap_totals.minutes+excluded.minutes,
    energetic_minutes=recap_totals.energetic_minutes+excluded.energetic_minutes,
    energy=recap_totals.energy+excluded.energy;

-- name: EventDevices :many
SELECT id, key, counter, participation, decided_at, detected
FROM bracelets WHERE id=ANY(@ids::bigint[]) AND key IS NOT NULL AND participation <> 'off'
ORDER BY id FOR UPDATE;

-- name: DetectDevice :exec
UPDATE bracelets SET staged=false, detected=true, counter=greatest(counter,$2) WHERE id=$1;

-- name: Participants :many
SELECT id, participation, decided_at FROM bracelets
WHERE participation IN ('crowd','wrapped') AND key IS NOT NULL;

-- name: SaveCrowdFrame :exec
INSERT INTO crowd_frames(at,total,payload) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING;

-- name: CrowdRange :one
SELECT (SELECT at FROM crowd_frames ORDER BY at LIMIT 1)::timestamptz AS first_at,
       (SELECT at FROM crowd_frames ORDER BY at DESC LIMIT 1)::timestamptz AS last_at
WHERE EXISTS (SELECT 1 FROM crowd_frames);

-- name: CrowdReplay :many
SELECT DISTINCT ON (date_bin(make_interval(secs => @step_seconds::double precision), at, @start_at::timestamptz)) payload
FROM crowd_frames WHERE at >= @start_at AND at < @end_at
ORDER BY date_bin(make_interval(secs => @step_seconds::double precision), at, @start_at::timestamptz), at;

-- name: CrowdActivity :many
SELECT date_bin(make_interval(secs => @step_seconds::double precision), at, @start_at::timestamptz)::timestamptz AS bucket,
       max(total)::int AS peak
FROM crowd_frames WHERE at >= @start_at AND at < @end_at GROUP BY bucket ORDER BY bucket;

-- name: SaveCrowdReport :exec
INSERT INTO crowd_reports(hour_at,payload) VALUES ($1,$2) ON CONFLICT DO NOTHING;

-- name: CrowdReports :many
SELECT payload FROM crowd_reports WHERE hour_at >= @start_at AND hour_at < @end_at ORDER BY hour_at;

-- name: BindMode :exec
INSERT INTO privacy_policy(mode)
SELECT @mode::text WHERE @mode::text='EVENT' OR (
    NOT EXISTS (SELECT 1 FROM bracelets) AND NOT EXISTS (SELECT 1 FROM gateways)
)
ON CONFLICT DO NOTHING;

-- name: RetireEvent :execrows
UPDATE privacy_policy SET retired=true WHERE mode='EVENT' AND ends_at<=now() AND NOT retired;

-- name: RetireDevices :exec
UPDATE bracelets SET key=NULL, participation='off', counter=0, battery=NULL, last_seen_at=NULL,
    detected=false, decided_at=NULL, claim_code=NULL;

-- name: ExpireRecaps :exec
WITH expired AS (
    SELECT 1 FROM privacy_policy WHERE mode='EVENT' AND ends_at <= now() - interval '24 hours'
), sets AS (
    DELETE FROM recap_sets WHERE EXISTS (SELECT 1 FROM expired)
), energy AS (
    DELETE FROM recap_energy WHERE EXISTS (SELECT 1 FROM expired)
)
DELETE FROM recap_totals WHERE EXISTS (SELECT 1 FROM expired);

-- name: PeakEnergy :one
-- PeakEnergy ranks 30-minute windows by total energy, so absent minutes add nothing. Minutes counts the recorded ones.
WITH windows AS (
    SELECT slot_at,
        sum(energy) OVER w AS energy,
        sum(minutes) OVER w AS minutes
    FROM recap_energy WHERE bracelet_id = @bracelet_id
    WINDOW w AS (ORDER BY slot_at RANGE BETWEEN CURRENT ROW AND interval '25 minutes' FOLLOWING)
), best AS (
    SELECT slot_at, energy, minutes FROM windows ORDER BY energy DESC, slot_at LIMIT 1
)
SELECT best.slot_at AS starts_at, best.energy::bigint AS energy, best.minutes::bigint AS minutes, (
    SELECT r.zone_id FROM recap_energy r
    WHERE r.bracelet_id = @bracelet_id AND r.slot_at >= best.slot_at AND r.slot_at < best.slot_at + interval '30 minutes'
    ORDER BY r.energy DESC, r.slot_at LIMIT 1
)::bigint AS zone_id
FROM best;

-- name: ExpireFrames :exec
DELETE FROM crowd_frames WHERE at < now()-interval '30 days';

-- name: ExpireReports :exec
DELETE FROM crowd_reports WHERE hour_at < now()-interval '90 days';

-- name: LockPolicy :one
SELECT * FROM privacy_policy FOR SHARE;

-- name: StageBracelet :one
INSERT INTO bracelets (key, staged) VALUES ($1, true)
ON CONFLICT (key) DO NOTHING RETURNING id;

-- name: HasTrackingHistory :one
SELECT (EXISTS (SELECT 1 FROM sightings)
    OR EXISTS (SELECT 1 FROM positions)
    OR EXISTS (SELECT 1 FROM zone_visits)
    OR EXISTS (SELECT 1 FROM bracelets WHERE last_seen_at IS NOT NULL)
    )::boolean AS has_history;
