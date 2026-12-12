-- +goose Up
CREATE TABLE accounts (
    email text PRIMARY KEY,
    password_hash bytea NOT NULL,
    role text NOT NULL CHECK (role IN ('admin', 'viewer')),
    enabled boolean NOT NULL DEFAULT true,
    revision bigint NOT NULL DEFAULT 1
);

CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    email text NOT NULL REFERENCES accounts ON DELETE CASCADE,
    revision bigint NOT NULL,
    expires_at timestamptz NOT NULL DEFAULT now() + interval '168 hours'
);
CREATE INDEX sessions_expiry ON sessions (expires_at);

-- +goose Down
DROP TABLE sessions, accounts;
