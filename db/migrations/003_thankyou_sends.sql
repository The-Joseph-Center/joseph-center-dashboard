-- One row per person per thank-you campaign, written whether the send
-- succeeded or failed.
--
-- The point of this table is that nobody is thanked twice. A thank-you that
-- arrives a second time stops reading as gratitude and starts reading as a
-- mailing list, which is the precise thing this whole exercise is trying not
-- to be. So the send is keyed on (campaign, recipient_key) and an existing row
-- means "already handled" — including a row that failed, which is held rather
-- than retried silently, because the reason a send failed is usually a bad
-- address and hammering it helps nobody.
--
-- Deliberately NOT letter_log. That table is Mona's handwritten-letter queue,
-- and an automated email appearing there as "written" would tell her a note
-- had been sent by hand when none had.

CREATE TABLE IF NOT EXISTS thankyou_sends (
  -- Which thank-you this was, e.g. 'colorado-gives-2026'. Scoped so a later
  -- year, or a different channel, is a separate campaign and not a duplicate.
  campaign      TEXT NOT NULL,
  -- Lowercased, trimmed email. The identity of a person for this purpose.
  recipient_key TEXT NOT NULL,

  sent_at       INTEGER NOT NULL DEFAULT (unixepoch()),
  sent_by       TEXT NOT NULL DEFAULT '',

  -- Copied rather than joined, so the record of what was sent survives a
  -- re-import that corrects a name or an address.
  email         TEXT NOT NULL DEFAULT '',
  donor_name    TEXT NOT NULL DEFAULT '',
  gift_count    INTEGER NOT NULL DEFAULT 0,
  total_cents   INTEGER NOT NULL DEFAULT 0,

  -- 'sent' | 'failed' | 'test'. A test send is recorded too, so a test to a
  -- real donor's address cannot be followed by a second, real one.
  status        TEXT NOT NULL DEFAULT 'sent',
  error         TEXT NOT NULL DEFAULT '',
  provider_id   TEXT NOT NULL DEFAULT '',

  PRIMARY KEY (campaign, recipient_key)
);

CREATE INDEX IF NOT EXISTS thankyou_sends_campaign_idx ON thankyou_sends(campaign, sent_at);
