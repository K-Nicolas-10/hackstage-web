-- +goose Up
CREATE TABLE zones (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL UNIQUE,
    kind text NOT NULL CHECK (kind IN ('stage', 'bar', 'food', 'camping', 'entrance', 'other')),
    color text NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
    -- [[x, y], ...] in metres from the map top-left.
    polygon jsonb NOT NULL CHECK (jsonb_typeof(polygon) = 'array' AND jsonb_array_length(polygon) >= 3),
    capacity integer CHECK (capacity > 0)
);

ALTER TABLE gateways ADD COLUMN zone_id bigint REFERENCES zones ON DELETE SET NULL;

CREATE TABLE zone_visits (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    bracelet_id bigint NOT NULL REFERENCES bracelets ON DELETE CASCADE,
    zone_id bigint NOT NULL REFERENCES zones ON DELETE CASCADE,
    entered_at timestamptz NOT NULL,
    left_at timestamptz CHECK (left_at >= entered_at)
);
CREATE UNIQUE INDEX zone_visits_one_open ON zone_visits (bracelet_id) WHERE left_at IS NULL;
CREATE INDEX zone_visits_zone_entered ON zone_visits (zone_id, entered_at);
CREATE INDEX zone_visits_bracelet_entered ON zone_visits (bracelet_id, entered_at);

CREATE TABLE positions (
    bracelet_id bigint NOT NULL REFERENCES bracelets ON DELETE CASCADE,
    at timestamptz NOT NULL,
    x_m double precision NOT NULL,
    y_m double precision NOT NULL,
    radius_m double precision NOT NULL,
    zone_id bigint REFERENCES zones ON DELETE SET NULL
);
CREATE INDEX positions_at ON positions USING brin (at);
CREATE INDEX positions_bracelet_at ON positions (bracelet_id, at);

-- +goose Down
DROP TABLE positions, zone_visits;
ALTER TABLE gateways DROP COLUMN zone_id;
DROP TABLE zones;
