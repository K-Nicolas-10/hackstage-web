-- +goose Up
CREATE TABLE site (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    name text NOT NULL DEFAULT 'Festival grounds',
    timezone text NOT NULL DEFAULT 'Europe/Bucharest',
    metres_per_px double precision NOT NULL DEFAULT 1 CHECK (metres_per_px > 0),
    map_image bytea,
    map_mime text NOT NULL DEFAULT '',
    width integer NOT NULL DEFAULT 0,
    height integer NOT NULL DEFAULT 0,
    image_version bigint NOT NULL DEFAULT 0
);
INSERT INTO site DEFAULT VALUES;

-- +goose Down
DROP TABLE site;
