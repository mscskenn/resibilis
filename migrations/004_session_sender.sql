ALTER TABLE owner_sessions ADD COLUMN sender_name text CHECK (length(sender_name) BETWEEN 1 AND 2048);
