CREATE TABLE receipt_owners (
  id uuid PRIMARY KEY,
  google_subject text NOT NULL UNIQUE CHECK (length(google_subject) > 0)
);

CREATE TABLE receipt_series (
  owner_id uuid NOT NULL REFERENCES receipt_owners (id),
  receipt_type text NOT NULL CHECK (receipt_type IN ('delivery', 'counter')),
  next_sequence bigint NOT NULL CHECK (next_sequence > 0),
  PRIMARY KEY (owner_id, receipt_type)
);

CREATE TABLE receipt_exports (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES receipt_owners (id),
  receipt_type text NOT NULL CHECK (receipt_type IN ('delivery', 'counter')),
  receipt_date date NOT NULL,
  company text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  pdf bytea NOT NULL CHECK (octet_length(pdf) > 0),
  checksum text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  filename text NOT NULL,
  template_version text NOT NULL,
  issue_key uuid NOT NULL,
  input_checksum text NOT NULL CHECK (input_checksum ~ '^[0-9a-f]{64}$'),
  page_count integer NOT NULL CHECK (page_count > 0),
  UNIQUE (owner_id, issue_key),
  UNIQUE (owner_id, receipt_type, id)
);

CREATE INDEX receipt_exports_history_idx ON receipt_exports (owner_id, created_at DESC, id DESC);

CREATE TABLE issued_receipts (
  export_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  receipt_type text NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  receipt_number text NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  receipt_date date NOT NULL,
  snapshot jsonb NOT NULL,
  PRIMARY KEY (export_id, position),
  UNIQUE (owner_id, receipt_number),
  UNIQUE (owner_id, receipt_type, sequence),
  FOREIGN KEY (owner_id, receipt_type, export_id) REFERENCES receipt_exports (owner_id, receipt_type, id),
  CHECK (receipt_number = (CASE receipt_type WHEN 'delivery' THEN 'D' ELSE 'C' END)
    || lpad(sequence::text, greatest(3, length(sequence::text)), '0'))
);
