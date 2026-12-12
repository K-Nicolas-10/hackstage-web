-- +goose Up
-- Demo settings let a bench or pitch show what the event privacy rules hide. They stay off by default.
CREATE TABLE demo_settings (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    individuals boolean NOT NULL DEFAULT false,
    simulation boolean NOT NULL DEFAULT false
);
INSERT INTO demo_settings DEFAULT VALUES;
ALTER TABLE bracelets ADD COLUMN simulated boolean NOT NULL DEFAULT false;
ALTER TABLE gateways ADD COLUMN simulated boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE gateways DROP COLUMN simulated;
ALTER TABLE bracelets DROP COLUMN simulated;
DROP TABLE demo_settings;
