-- +goose Up
CREATE TABLE performances (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    zone_id bigint NOT NULL REFERENCES zones ON DELETE CASCADE,
    artist text NOT NULL CHECK (artist <> ''),
    spotify_artist_id text NOT NULL DEFAULT '' CHECK (spotify_artist_id ~ '^[0-9A-Za-z]{0,22}$'),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at > starts_at)
);
CREATE INDEX performances_zone_starts ON performances (zone_id, starts_at);
-- Event mode credits whole minutes to the set on stage. It keeps no visit times.
CREATE TABLE recap_sets (
    bracelet_id bigint NOT NULL REFERENCES bracelets ON DELETE CASCADE,
    performance_id bigint NOT NULL REFERENCES performances ON DELETE CASCADE,
    minutes integer NOT NULL,
    PRIMARY KEY (bracelet_id, performance_id)
);

-- +goose Down
DROP TABLE recap_sets, performances;
