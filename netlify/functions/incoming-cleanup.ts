import { turso } from './_lib/staff-directory';
import { driveAccessToken, driveConfigured } from './_lib/google-drive';
import { ensureTree, listUploads, trashFile } from '../../src/lib/postBriefDrive';
import { cleanupPlan, mediaIdsOf, GRACE_DAYS } from '../../src/lib/incomingCleanup';
import { uploaderTag } from '../../src/lib/volunteerUpload';

/**
 * Nightly: files left in "Incoming uploads" for more than two weeks go to
 * the shared drive's trash (restorable there for 30 days). What decides, and
 * what is never touched, is in src/lib/incomingCleanup.ts.
 *
 * Scheduled in netlify.toml, so it has no caller to authenticate. It only
 * ever trashes files this app itself uploaded into Incoming.
 *
 * If the database cannot say which files are protected, it does nothing —
 * a missed night costs nothing; trashing a file waiting to be filed would.
 */
export async function handler() {
  if (!driveConfigured()) {
    console.error('incoming-cleanup: Drive not configured; nothing done');
    return { statusCode: 500, body: 'not configured' };
  }

  // 1. What must be kept: files of stories and volunteer sends still waiting to be filed.
  let fileIds: Set<string>;
  let uploaders: Set<string>;
  try {
    const db = turso();
    const stories = await db.execute(`SELECT answers FROM post_briefs WHERE state IN ('failed', 'filing')`);
    fileIds = new Set(stories.rows.flatMap((r) => mediaIdsOf(String(r.answers ?? ''))));
    const sends = await db.execute(`SELECT DISTINCT link_id FROM volunteer_batches WHERE state IN ('failed', 'filing')`);
    uploaders = new Set(sends.rows.map((r) => uploaderTag(Number(r.link_id))));
  } catch (err) {
    console.error('incoming-cleanup: could not read what is protected; nothing done:', err);
    return { statusCode: 500, body: 'database unavailable' };
  }

  // 2. What is there, and the plan.
  try {
    const token = await driveAccessToken();
    const { incoming } = await ensureTree(token);
    const files = await listUploads(token, incoming);
    const { trash, kept } = cleanupPlan(files, new Date(), { fileIds, uploaders });

    let trashed = 0;
    for (const f of trash) {
      try { await trashFile(token, f.id); trashed++; } catch (err) { console.error(`incoming-cleanup: could not trash ${f.id}:`, err); }
    }
    const held = kept.filter((k) => k.reason !== 'recent');
    console.log(
      `incoming-cleanup: ${files.length} in Incoming; trashed ${trashed} older than ${GRACE_DAYS} days; ` +
      `kept ${kept.length - held.length} recent` +
      (held.length ? `, and ${held.length} old but protected (${[...new Set(held.map((k) => k.reason))].join(', ')})` : '')
    );
    return { statusCode: 200, body: JSON.stringify({ inIncoming: files.length, trashed, protected: held.length }) };
  } catch (err) {
    console.error('incoming-cleanup:', err);
    return { statusCode: 502, body: 'drive unavailable' };
  }
}
