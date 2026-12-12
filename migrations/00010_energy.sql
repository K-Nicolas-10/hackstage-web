-- +goose Up
ALTER TABLE recap_totals ADD COLUMN energetic_minutes integer NOT NULL DEFAULT 0;

-- +goose Down
ALTER TABLE recap_totals DROP COLUMN energetic_minutes;
