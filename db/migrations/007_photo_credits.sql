-- Volunteer photographers' credit: how they want to be named, and a link to
-- their other work. See src/lib/photoCredit.ts.
--
-- Stored on the upload link, one per photographer, and looked up live when a
-- library photo is shown, so a later change or opt-out applies to every photo
-- they have sent. Every column is nullable and new, so code that predates this
-- migration is unaffected by it; existing links (Raven's included) start as
-- "not answered yet" and their page asks on the next visit.
--
--   credit_choice       NULL not answered yet · 'credit' · 'none'
--   credit_link_status  NULL no link or handle · 'pending' · 'approved' · 'rejected'
--                       (one status covers the website and the handle together;
--                       changing either puts it back to 'pending')
-- One transaction: ADD COLUMN is not repeatable, so a half-applied file
-- could not simply be run again.
BEGIN;
ALTER TABLE upload_links ADD COLUMN credit_choice TEXT;
ALTER TABLE upload_links ADD COLUMN credit_name TEXT;
ALTER TABLE upload_links ADD COLUMN credit_url TEXT;
ALTER TABLE upload_links ADD COLUMN credit_instagram TEXT;
ALTER TABLE upload_links ADD COLUMN credit_updated_at INTEGER;
ALTER TABLE upload_links ADD COLUMN credit_link_status TEXT;
ALTER TABLE upload_links ADD COLUMN credit_link_reviewed_by TEXT;
ALTER TABLE upload_links ADD COLUMN credit_link_reviewed_at INTEGER;
COMMIT;
