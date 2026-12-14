ALTER TABLE accounts ADD COLUMN recovery_hash text;
ALTER TABLE accounts ADD COLUMN recovery_expires_at timestamptz;
ALTER TABLE accounts ADD COLUMN recovery_account_version text;
CREATE UNIQUE INDEX accounts_recovery_hash_idx ON accounts (recovery_hash) WHERE recovery_hash IS NOT NULL;
