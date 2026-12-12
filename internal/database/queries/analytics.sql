-- name: ZoneStats :many
SELECT coalesce(zone_id, 0)::bigint AS zone,
       count(*) AS entries, count(DISTINCT bracelet_id) AS visitors,
       count(left_at) AS completed,
       coalesce(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM left_at - entered_at)), 0)::float8 AS median,
       coalesce(percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM left_at - entered_at)), 0)::float8 AS p90
FROM zone_visits
WHERE entered_at >= @start_at AND entered_at < @end_at
GROUP BY GROUPING SETS ((zone_id), ())
ORDER BY entries DESC, zone;

-- name: VisitBuckets :many
SELECT zone_id, date_trunc(@period::text, entered_at, @tz::text)::timestamptz AS bucket,
       count(*) AS entries, count(DISTINCT bracelet_id) AS visitors
FROM zone_visits
WHERE entered_at >= @start_at AND entered_at < @end_at
GROUP BY zone_id, bucket ORDER BY bucket, zone_id;

-- name: ZoneFlows :many
WITH transitions AS (
    SELECT lag(zone_id) OVER (PARTITION BY bracelet_id ORDER BY entered_at, id) AS origin, zone_id AS destination,
           lag(left_at) OVER (PARTITION BY bracelet_id ORDER BY entered_at, id) AS departed, entered_at
    FROM zone_visits
    WHERE entered_at < sqlc.arg(end_at)::timestamptz
      AND (entered_at >= sqlc.arg(start_at)::timestamptz OR left_at >= sqlc.arg(start_at)::timestamptz - interval '5 minutes')
)
SELECT origin::bigint AS source_zone, destination::bigint AS target_zone, count(*) AS moves
FROM transitions
WHERE entered_at >= sqlc.arg(start_at) AND origin <> destination
  AND entered_at BETWEEN departed AND departed + interval '5 minutes'
GROUP BY origin, destination
ORDER BY moves DESC, origin, destination;

-- name: OpenAlerts :many
SELECT * FROM alerts WHERE closed_at IS NULL;

-- name: RecordAlert :exec
INSERT INTO alerts(zone_id, opened_at, critical_at, below_since, closed_at, peak_count, capacity)
VALUES ($1,$2,$3,$4,$5,$6,$7)
ON CONFLICT (zone_id, opened_at) DO UPDATE SET critical_at=excluded.critical_at,
    below_since=excluded.below_since, closed_at=excluded.closed_at, peak_count=excluded.peak_count;

-- name: AlertHistory :many
SELECT * FROM alerts
WHERE opened_at < @end_at AND (closed_at IS NULL OR closed_at >= @start_at)
ORDER BY opened_at DESC, zone_id LIMIT 501;
