-- +goose Up
ALTER TABLE recap_totals ADD COLUMN energetic_minutes integer NOT NULL DEFAULT 0;

-- Five-minute slots keep the "most energetic 30 minutes" answerable at about 96 rows a night.
CREATE TABLE recap_energy (
    bracelet_id bigint NOT NULL REFERENCES bracelets ON DELETE CASCADE,
    slot_at timestamptz NOT NULL,
    zone_id bigint NOT NULL REFERENCES zones ON DELETE CASCADE,
    energy integer NOT NULL,
    minutes integer NOT NULL,
    PRIMARY KEY (bracelet_id, slot_at)
);

-- +goose Down
DROP TABLE recap_energy;
ALTER TABLE recap_totals DROP COLUMN energetic_minutes;
