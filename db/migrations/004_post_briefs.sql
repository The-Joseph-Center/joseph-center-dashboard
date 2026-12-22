-- Post briefs: what staff send in so a social post can be built later.
--
-- The answers are stored whole, as checked by checkAnswers() in
-- src/lib/postBrief.ts — only known, shown questions. `kind` and `event_date`
-- are copied out so the queue can sort and filter without parsing JSON.
--
-- `state` mirrors the folder the brief's media sits in, in the shared drive:
--   filing  being filed right now (a brief stuck here means the filing step died)
--   ready   "Ready to post"
--   hold    "On hold — check first" — consent or a note needs a look
--   posted  "Posted"
--   failed  saved, but its media could not be filed; see `note`
CREATE TABLE IF NOT EXISTS post_briefs (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  submitted_by  TEXT    NOT NULL,
  submitted_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  answers       TEXT    NOT NULL,
  postability   TEXT    NOT NULL,
  state         TEXT    NOT NULL DEFAULT 'filing',
  kind          TEXT,
  event_date    TEXT,
  folder_id     TEXT,
  folder_url    TEXT,
  note          TEXT,
  updated_at    INTEGER,
  updated_by    TEXT
);

CREATE INDEX IF NOT EXISTS post_briefs_by_state ON post_briefs (state, event_date);
