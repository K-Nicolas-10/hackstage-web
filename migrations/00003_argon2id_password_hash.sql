-- +goose Up
-- Existing bcrypt hashes stop verifying. Reset each password with the accounts CLI.
ALTER TABLE accounts ALTER COLUMN password_hash TYPE text USING convert_from(password_hash, 'UTF8');

-- +goose Down
ALTER TABLE accounts ALTER COLUMN password_hash TYPE bytea USING convert_to(password_hash, 'UTF8');
