-- Volunteer photographers: personal upload links, and what they send.
--
-- Volunteers cannot sign in to the dashboard, so each gets a link of their
-- own. Only a SHA-256 hash of the link's secret is stored: a copy of this
-- table cannot be used to upload. A link only ever allows uploading into
-- "Volunteer uploads — review first" in the shared drive; nothing reaches the
-- photo library until a staff member reviews it.
CREATE TABLE IF NOT EXISTS upload_links (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash    TEXT    NOT NULL UNIQUE,
  name          TEXT    NOT NULL,
  email         TEXT,
  created_by    TEXT    NOT NULL,
  created_at    INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at    INTEGER NOT NULL,
  revoked_at    INTEGER,
  revoked_by    TEXT,
  max_files     INTEGER NOT NULL DEFAULT 200,
  -- Counted when an upload STARTS, so a link cannot be used for unlimited
  -- abandoned uploads either.
  used_files    INTEGER NOT NULL DEFAULT 0,
  last_used_at  INTEGER
);

-- One send from a volunteer: its files sit together in one folder for review.
--   filing    being filed right now
--   review    waiting for staff
--   accepted  reviewed; chosen files moved into the photo library
--   rejected  reviewed; files sent to the shared drive's trash
--   failed    saved, but its files could not be filed (see note)
CREATE TABLE IF NOT EXISTS volunteer_batches (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id        INTEGER NOT NULL REFERENCES upload_links (id),
  submitted_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  taken_on       TEXT,
  category       TEXT,
  about          TEXT,
  recognizable   TEXT,
  children       TEXT,
  state          TEXT    NOT NULL DEFAULT 'filing',
  folder_id      TEXT,
  file_count     INTEGER NOT NULL DEFAULT 0,
  note           TEXT,
  reviewed_by    TEXT,
  reviewed_at    INTEGER,
  accepted_count INTEGER
);

CREATE INDEX IF NOT EXISTS volunteer_batches_by_state ON volunteer_batches (state, submitted_at);
