-- +goose Up
ALTER TABLE bracelets ALTER COLUMN key DROP NOT NULL;
ALTER TABLE bracelets ADD COLUMN staged boolean NOT NULL DEFAULT false,
    ADD COLUMN detected boolean NOT NULL DEFAULT false,
    ADD COLUMN participation text NOT NULL DEFAULT 'pending' CHECK (participation IN ('pending','off','crowd','wrapped')),
    ADD COLUMN decided_at timestamptz;
CREATE UNIQUE INDEX bracelet_device_key ON bracelets (key);
CREATE TABLE privacy_policy (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    mode text NOT NULL CHECK (mode IN ('EVENT','DEMO')),
    ends_at timestamptz,
    retired boolean NOT NULL DEFAULT false
);

CREATE TABLE crowd_frames (
    at timestamptz PRIMARY KEY,
    total integer NOT NULL,
    payload bytea NOT NULL
);
CREATE TABLE crowd_reports (
    hour_at timestamptz PRIMARY KEY,
    payload bytea NOT NULL
);
CREATE TABLE recap_totals (
    bracelet_id bigint NOT NULL REFERENCES bracelets ON DELETE CASCADE,
    zone_id bigint NOT NULL REFERENCES zones ON DELETE CASCADE,
    minutes integer NOT NULL,
    PRIMARY KEY (bracelet_id,zone_id)
);

-- +goose Down
DROP TABLE recap_totals, crowd_reports, crowd_frames, privacy_policy;
ALTER TABLE bracelets DROP COLUMN staged, DROP COLUMN detected, DROP COLUMN participation, DROP COLUMN decided_at;
DROP INDEX bracelet_device_key;
UPDATE bracelets SET key = uuid_send(gen_random_uuid()) WHERE key IS NULL;
ALTER TABLE bracelets ALTER COLUMN key SET NOT NULL;
