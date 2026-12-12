-- +goose Up
CREATE INDEX positions_frame_at ON positions (at);

-- +goose Down
DROP INDEX positions_frame_at;
