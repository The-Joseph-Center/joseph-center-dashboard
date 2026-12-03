-- Gifts the organization received somewhere other than our own Stripe account.
--
-- Why this table exists: every giving figure this dashboard has ever shown came
-- from Stripe, and Stripe only sees the website. The Joseph Center also has a
-- Colorado Gives account that receives gifts continuously -- through late 2026,
-- more than the Giving Tuesday campaign produced, with no ask behind it -- and
-- nothing in this codebase could see a cent of it. So "Total received" on the
-- giving page was short by a whole channel, and a donor who gave only through
-- Colorado Gives was invisible to the year-end letter export. Mona writes to
-- every donor; she could not write to that one, and nothing told her so.
--
-- Deliberately generic ('external_gifts', keyed on `source`) rather than a
-- colorado_gives table. The gap is not specific to one platform: Facebook
-- fundraisers, a future DAF, and the cash and checks that come through the door
-- have exactly the same shape and exactly the same problem. A second table per
-- channel would mean a second query in every reader.
--
-- This is a LEDGER OF IMPORTS, not a source of truth. Colorado Gives remains
-- the record for its own gifts; rows here are a copy, and `raw` keeps the
-- original CSV row so a mapping mistake can be re-derived rather than re-typed.
CREATE TABLE IF NOT EXISTS external_gifts (
  -- 'colorado-gives', 'offline', ... Lowercase slug, set by the importer.
  source        TEXT    NOT NULL,

  -- The giving platform's own identifier for this gift. The idempotency key:
  -- re-importing an overlapping date range must not double-count, because the
  -- natural way to use this tool is to export "this month" every month and let
  -- the edges overlap.
  --
  -- When the export carries no id column the importer synthesizes one from the
  -- gift's own values and prefixes it 'derived:'. That is a weaker key -- if the
  -- platform later corrects an amount, the corrected row imports as a second
  -- gift -- so the importer says so out loud rather than hiding it.
  external_id   TEXT    NOT NULL,

  -- Unix seconds. Date-only exports are anchored at noon America/Denver, so a
  -- gift dated 31 December stays in that tax year no matter where it is read.
  given_at      INTEGER NOT NULL,

  gross_cents   INTEGER NOT NULL,
  -- Nullable because not every export reports them. A missing fee is not zero
  -- fees, and storing 0 would silently overstate what the organization kept.
  fee_cents     INTEGER,
  net_cents     INTEGER,

  donor_name    TEXT    NOT NULL DEFAULT '',
  donor_email   TEXT    NOT NULL DEFAULT '',
  address       TEXT    NOT NULL DEFAULT '',
  city          TEXT    NOT NULL DEFAULT '',
  state         TEXT    NOT NULL DEFAULT '',
  zip           TEXT    NOT NULL DEFAULT '',

  recurring     INTEGER NOT NULL DEFAULT 0,
  anonymous     INTEGER NOT NULL DEFAULT 0,
  offline       INTEGER NOT NULL DEFAULT 0,
  refunded      INTEGER NOT NULL DEFAULT 0,

  -- Fund, campaign or designation, as the platform worded it.
  designation   TEXT    NOT NULL DEFAULT '',

  -- The original row, JSON, keyed by the export's own column names. Kept so a
  -- bad column mapping is recoverable: the fix is a re-read of `raw`, not an
  -- apology to a donor and a fresh export.
  raw           TEXT    NOT NULL DEFAULT '{}',

  imported_at   INTEGER NOT NULL DEFAULT (unixepoch()),
  -- The Okta login of whoever uploaded it. A figure that reaches a 990 should
  -- be traceable to a person.
  imported_by   TEXT    NOT NULL DEFAULT '',

  PRIMARY KEY (source, external_id)
);

-- Year-end totals and the monthly report both ask "gifts between these two
-- instants", which is the only question anything asks of this table.
CREATE INDEX IF NOT EXISTS external_gifts_given_at_idx
  ON external_gifts(given_at);

-- The letter export groups by donor the same way the Stripe path does: email
-- where there is one, name where there isn't.
CREATE INDEX IF NOT EXISTS external_gifts_donor_email_idx
  ON external_gifts(donor_email);
