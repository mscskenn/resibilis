CREATE TABLE owner_sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  challenge_hash text NOT NULL UNIQUE CHECK (challenge_hash ~ '^[0-9a-f]{64}$'),
  owner_id uuid NOT NULL REFERENCES receipt_owners (id),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE INDEX owner_sessions_expiry_idx ON owner_sessions (expires_at);
