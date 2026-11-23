CREATE TABLE workspace_invites (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  email text NOT NULL CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  redeemed_owner_id uuid REFERENCES receipt_owners (id),
  CHECK ((redeemed_at IS NULL) = (redeemed_owner_id IS NULL))
);
