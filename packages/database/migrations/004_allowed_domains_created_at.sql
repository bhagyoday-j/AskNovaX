-- allowed_domains was created without a timestamp; the dashboard orders domains
-- by creation time and the platform detail view shows when they were added.
ALTER TABLE allowed_domains
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
