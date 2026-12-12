-- name: HistoryRange :one
SELECT (SELECT at FROM positions ORDER BY at LIMIT 1)::timestamptz AS first_at,
       (SELECT at FROM positions ORDER BY at DESC LIMIT 1)::timestamptz AS last_at
WHERE EXISTS (SELECT 1 FROM positions);

-- name: ReplayPositions :many
WITH frames AS (
    SELECT min(src.at) AS at
    FROM positions src
    WHERE src.at >= @start_at AND src.at < @end_at
    GROUP BY date_bin(make_interval(secs => @step_seconds::double precision), src.at, @start_at)
)
SELECT p.bracelet_id, p.at, p.x_m, p.y_m, p.radius_m, p.zone_id
FROM positions p JOIN frames USING (at)
ORDER BY p.at, p.bracelet_id
LIMIT 40001;

-- name: HistoryOverlaps :one
SELECT EXISTS (
    SELECT 1 FROM positions WHERE bracelet_id = ANY(@ids::bigint[]) AND at >= @start_at
    UNION ALL
    SELECT 1 FROM zone_visits WHERE bracelet_id = ANY(@ids::bigint[]) AND (left_at IS NULL OR left_at > @start_at)
)::boolean AS overlaps;

-- name: InsertVisits :copyfrom
INSERT INTO zone_visits (bracelet_id, zone_id, entered_at, left_at) VALUES ($1, $2, $3, $4);

-- name: ReplayActivity :many
WITH snapshots AS (
    SELECT p.at, count(*) AS tracked
    FROM positions p
    WHERE p.at >= @start_at AND p.at < @end_at
    GROUP BY p.at
)
SELECT date_bin(make_interval(secs => @step_seconds::double precision), s.at, @start_at::timestamptz)::timestamptz AS bucket,
       max(s.tracked)::bigint AS peak
FROM snapshots s
GROUP BY bucket
ORDER BY bucket;
