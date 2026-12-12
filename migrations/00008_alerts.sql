-- +goose Up
CREATE TABLE alerts (
    zone_id bigint NOT NULL REFERENCES zones ON DELETE CASCADE,
    opened_at timestamptz NOT NULL,
    critical_at timestamptz,
    below_since timestamptz,
    closed_at timestamptz,
    peak_count integer NOT NULL CHECK (peak_count > 0),
    capacity integer NOT NULL CHECK (capacity > 0),
    PRIMARY KEY (zone_id, opened_at)
);
CREATE UNIQUE INDEX alerts_one_open ON alerts (zone_id) WHERE closed_at IS NULL;
CREATE INDEX alerts_timeline ON alerts (opened_at DESC);
CREATE INDEX zone_visits_entered ON zone_visits (entered_at);

-- +goose Down
DROP INDEX zone_visits_entered;
DROP TABLE alerts;
