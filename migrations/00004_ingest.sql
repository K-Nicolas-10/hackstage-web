-- +goose Up
CREATE TABLE gateways (
    id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
    token_hash bytea NOT NULL UNIQUE,
    x_m double precision,
    y_m double precision,
    rssi_1m double precision NOT NULL DEFAULT -59,
    path_loss_n double precision NOT NULL DEFAULT 2.5,
    firmware_version text,
    last_seen_at timestamptz,
    last_uptime_ms bigint,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE bracelets (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    key bytea NOT NULL CHECK (length(key) = 16),
    counter bigint NOT NULL DEFAULT 0 CHECK (counter BETWEEN 0 AND 4294967295),
    claim_code text UNIQUE,
    battery smallint CHECK (battery BETWEEN 0 AND 100),
    last_seen_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sightings (
    gateway_id text NOT NULL REFERENCES gateways ON DELETE CASCADE,
    bracelet_id bigint NOT NULL REFERENCES bracelets ON DELETE CASCADE,
    rssi_mean smallint NOT NULL,
    rssi_max smallint NOT NULL,
    count integer NOT NULL,
    seen_at timestamptz NOT NULL
);
-- Rows arrive in seen_at order, so a BRIN index serves time ranges at a fraction of a btree's size.
CREATE INDEX sightings_seen_at ON sightings USING brin (seen_at);
CREATE INDEX sightings_bracelet_seen_at ON sightings (bracelet_id, seen_at);

-- +goose Down
DROP TABLE sightings, bracelets, gateways;
