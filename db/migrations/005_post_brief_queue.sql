-- The post brief queue: who has a brief, what happened to it, and Coffee Chat.
--
-- A new state joins those in 004:
--   unused  "Not used" — set aside on purpose, with a reason. Its folder moves
--           out of "Ready to post" so nobody picks its photos by mistake.
--
-- claimed_by / claimed_at say who is building the post right now. A claim is a
-- courtesy, not a lock: anyone can take a brief over, and the log records it,
-- so a post never stalls because the person who claimed it is out.
--
-- coffee_chat records the follow-up on a Coffee Chat yes:
--   invited    the invitation went out
--   not-now    decided against, for now (the reason is in the log)
ALTER TABLE post_briefs ADD COLUMN claimed_by TEXT;
ALTER TABLE post_briefs ADD COLUMN claimed_at INTEGER;
ALTER TABLE post_briefs ADD COLUMN coffee_chat TEXT;

-- Every change to a brief, oldest first. The brief row holds where it is now;
-- this holds how it got there, which is what the next person needs.
CREATE TABLE IF NOT EXISTS post_brief_events (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  brief_id  INTEGER NOT NULL REFERENCES post_briefs (id),
  at        INTEGER NOT NULL DEFAULT (unixepoch()),
  by        TEXT    NOT NULL,
  action    TEXT    NOT NULL,
  note      TEXT
);

CREATE INDEX IF NOT EXISTS post_brief_events_by_brief ON post_brief_events (brief_id, at);
