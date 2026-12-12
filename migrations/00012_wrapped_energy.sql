-- +goose Up
-- Energy sums each recorded minute's 0 to 100 movement. Divide by minutes for the mean.
ALTER TABLE recap_totals ADD COLUMN energy integer NOT NULL DEFAULT 0;
ALTER TABLE recap_sets ADD COLUMN energy integer NOT NULL DEFAULT 0;

-- +goose Down
ALTER TABLE recap_sets DROP COLUMN energy;
ALTER TABLE recap_totals DROP COLUMN energy;
