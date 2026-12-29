import { requireCapability, denial } from './_lib/verify-okta';
import { JSON_HEADERS } from './_lib/http';
import { turso } from './_lib/staff-directory';
import { driveAccessToken, driveConfigured } from './_lib/google-drive';
import { category, libraryConsent, libraryFileName } from '../../src/lib/photoLibrary';
import {
  DEFAULT_LINK_DAYS, DEFAULT_MAX_FILES, LINK_DAYS, VOLUNTEER_PATH, VOLUNTEER_CHILDREN, VOLUNTEER_RECOGNIZABLE,
  hashSecret, linkStatus, newSecret,
} from '../../src/lib/volunteerUpload';
import { ensureLibrary, extensionFor, fileInto, folderUrl, listMedia, trashFile } from '../../src/lib/postBriefDrive';
import { creditFromRow, creditLines, creditSummary } from '../../src/lib/photoCredit';

/**
 * The content team's side of volunteer uploads.
 *
 *   GET                 links, and sends waiting for review (plus recent ones)
 *   GET ?batch=N        a send's files
 *   POST create {name, email?, days}   a new personal link — its URL is shown ONCE
 *   POST revoke {id}
 *   POST credit-link {id, decision: 'approve' | 'reject'}
 *        a photographer's website/handle, checked once before any caption uses it
 *   POST accept {batchId, fileIds, category, recognizable, children}
 *        the chosen files move into the photo library; the rest go to the trash
 *   POST reject {batchId, note}        the whole send goes to the trash
 *
 * Accepting asks the library's own consent questions of the reviewer. What
 * the volunteer said is context, never clearance.
 */

const reply = (statusCode: number, body: unknown) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) });
const BASE = 'https://dashboard.josephcentergj.com';
const now = () => Math.floor(Date.now() / 1000);
const label = (list: readonly { value: string; label: string }[], v: unknown) => list.find((o) => o.value === v)?.label ?? String(v ?? '');

export async function handler(event: {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  body: string | null;
}) {
  const auth = await requireCapability(event.headers, 'content');
  if (!auth.ok) return denial(auth);
  if (!auth.email) return reply(403, { error: 'Your sign-in carries no email address.' });
  const me = auth.email.toLowerCase();
  const db = turso();

  if (event.httpMethod === 'GET') {
    const batchParam = event.queryStringParameters?.batch;
    if (batchParam) {
      const b = (await db.execute({ sql: 'SELECT folder_id FROM volunteer_batches WHERE id = ?', args: [Number(batchParam)] })).rows[0];
      if (!b?.folder_id) return reply(404, { error: 'That send has no folder.' });
      if (!driveConfigured()) return reply(503, { error: 'The shared drive is not connected.' });
      try {
        const token = await driveAccessToken();
        const files = (await listMedia(token, String(b.folder_id))).filter((f) => /^(image|video)\//.test(f.mimeType));
        return reply(200, { files: files.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType })).sort((x, y) => x.name.localeCompare(y.name)) });
      } catch (err) {
        console.error('volunteer-links: listing:', err);
        return reply(502, { error: 'Could not reach the shared drive.' });
      }
    }

    const links = (await db.execute(
      `SELECT l.*, (SELECT COUNT(*) FROM volunteer_batches b WHERE b.link_id = l.id) AS sends
       FROM upload_links l ORDER BY (l.revoked_at IS NULL AND l.expires_at > unixepoch()) DESC, l.created_at DESC LIMIT 200`
    )).rows;
    const batches = (await db.execute(
      `SELECT b.*, l.name AS volunteer, l.email AS volunteer_email FROM volunteer_batches b JOIN upload_links l ON l.id = b.link_id
       WHERE b.state IN ('review', 'failed', 'filing') OR b.reviewed_at > unixepoch() - 30 * 86400
       ORDER BY CASE WHEN b.state IN ('review', 'failed', 'filing') THEN 0 ELSE 1 END, b.submitted_at DESC LIMIT 100`
    )).rows;

    return reply(200, {
      days: LINK_DAYS, defaultDays: DEFAULT_LINK_DAYS,
      links: links.map((l) => ({
        id: Number(l.id), name: String(l.name), email: l.email == null ? null : String(l.email),
        createdBy: String(l.created_by), createdAt: Number(l.created_at), expiresAt: Number(l.expires_at),
        usedFiles: Number(l.used_files), maxFiles: Number(l.max_files), sends: Number(l.sends),
        lastUsedAt: l.last_used_at == null ? null : Number(l.last_used_at),
        status: linkStatus({ expiresAt: Number(l.expires_at), revokedAt: l.revoked_at == null ? null : Number(l.revoked_at), maxFiles: Number(l.max_files), usedFiles: Number(l.used_files) }, now()),
        credit: (() => {
          const c = creditFromRow(l);
          return { ...c, summary: creditSummary(c), lines: creditLines(c) };
        })(),
      })),
      batches: batches.map((b) => ({
        id: Number(b.id), volunteer: String(b.volunteer), volunteerEmail: b.volunteer_email == null ? null : String(b.volunteer_email),
        submittedAt: Number(b.submitted_at), takenOn: b.taken_on == null ? null : String(b.taken_on),
        category: b.category == null ? null : String(b.category), about: b.about == null ? null : String(b.about),
        recognizable: label(VOLUNTEER_RECOGNIZABLE, b.recognizable), children: label(VOLUNTEER_CHILDREN, b.children),
        childrenYes: b.children === 'yes', state: String(b.state), fileCount: Number(b.file_count),
        folderUrl: b.folder_id == null ? null : folderUrl(String(b.folder_id)), note: b.note == null ? null : String(b.note),
        reviewedBy: b.reviewed_by == null ? null : String(b.reviewed_by), reviewedAt: b.reviewed_at == null ? null : Number(b.reviewed_at),
        acceptedCount: b.accepted_count == null ? null : Number(b.accepted_count),
      })),
    });
  }

  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  let body: Record<string, unknown>;
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Bad request' }); }

  // ─── Links ────────────────────────────────────────────────────────────────
  if (body.action === 'create') {
    const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    const email = typeof body.email === 'string' ? body.email.trim().slice(0, 200) : '';
    const days = LINK_DAYS.includes(Number(body.days) as (typeof LINK_DAYS)[number]) ? Number(body.days) : DEFAULT_LINK_DAYS;
    if (!name) return reply(400, { error: "Give the photographer's name." });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'That email does not look right.' });
    const secret = newSecret();
    await db.execute({
      sql: 'INSERT INTO upload_links (token_hash, name, email, created_by, expires_at, max_files) VALUES (?, ?, ?, ?, ?, ?)',
      args: [await hashSecret(secret), name, email || null, me, now() + days * 86400, DEFAULT_MAX_FILES],
    });
    // The only time the secret leaves the server. It is not stored anywhere readable.
    return reply(200, { url: `${BASE}${VOLUNTEER_PATH}#${secret}`, days });
  }

  if (body.action === 'revoke') {
    const r = await db.execute({
      sql: 'UPDATE upload_links SET revoked_at = ?, revoked_by = ? WHERE id = ? AND revoked_at IS NULL',
      args: [now(), me, Number(body.id)],
    });
    return r.rowsAffected ? reply(200, { ok: true }) : reply(404, { error: 'No such link, or it is already off.' });
  }

  // ─── A photographer's credit link ─────────────────────────────────────────
  // The website and handle go out under JC's name, so one look before first use.
  // The photographer changing either puts it back to pending (volunteer-upload.ts).
  if (body.action === 'credit-link') {
    const decision = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : null;
    if (!decision) return reply(400, { error: 'Approve or reject.' });
    const r = await db.execute({
      sql: `UPDATE upload_links SET credit_link_status = ?, credit_link_reviewed_by = ?, credit_link_reviewed_at = ?
            WHERE id = ? AND credit_link_status IS NOT NULL AND credit_choice = 'credit'`,
      args: [decision, me, now(), Number(body.id)],
    });
    return r.rowsAffected ? reply(200, { ok: true, status: decision }) : reply(404, { error: 'That photographer has no link to review. Reload to see.' });
  }

  // ─── Reviewing a send ─────────────────────────────────────────────────────
  if (body.action !== 'accept' && body.action !== 'reject') return reply(400, { error: 'Unknown action.' });
  const id = Number(body.batchId);
  const b = (await db.execute({
    sql: `SELECT b.state, b.folder_id, b.children, l.id AS link_id, l.name, l.credit_choice, l.credit_name, l.credit_url, l.credit_instagram, l.credit_link_status
          FROM volunteer_batches b JOIN upload_links l ON l.id = b.link_id WHERE b.id = ?`,
    args: [id],
  })).rows[0];
  if (!b) return reply(404, { error: 'No such send.' });
  if (b.state !== 'review') return reply(409, { error: 'This send has already been reviewed, or is not ready for review.' });
  if (!b.folder_id || !driveConfigured()) return reply(503, { error: 'The shared drive is not connected.' });
  const folder = String(b.folder_id);
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';

  // Claim the review first, so two reviewers cannot both act on one send.
  const claimed = await db.execute({
    sql: `UPDATE volunteer_batches SET state = 'reviewing', reviewed_by = ?, reviewed_at = ? WHERE id = ? AND state = 'review'`,
    args: [me, now(), id],
  });
  if (!claimed.rowsAffected) return reply(409, { error: 'Someone else is reviewing this send. Reload to see.' });
  const undo = () => db.execute({ sql: `UPDATE volunteer_batches SET state = 'review', reviewed_by = NULL, reviewed_at = NULL WHERE id = ?`, args: [id] }).catch(() => {});

  try {
    const token = await driveAccessToken();

    if (body.action === 'reject') {
      if (!note) { await undo(); return reply(400, { error: 'Say why, for the record.' }); }
      await trashFile(token, folder);
      await db.execute({ sql: `UPDATE volunteer_batches SET state = 'rejected', note = ?, accepted_count = 0 WHERE id = ?`, args: [note, id] });
      return reply(200, { ok: true });
    }

    const cat = category(typeof body.category === 'string' ? body.category : '');
    if (!cat) { await undo(); return reply(400, { error: 'Pick a category.' }); }
    const consent = libraryConsent(String(body.recognizable ?? ''), String(body.children ?? ''));
    if ('reason' in consent) { await undo(); return reply(400, { error: consent.reason }); }
    const inFolder = new Map((await listMedia(token, folder)).map((f) => [f.id, f]));
    const wanted = Array.isArray(body.fileIds) ? (body.fileIds as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    if (!wanted.length) { await undo(); return reply(400, { error: 'Tick at least one to keep, or reject the send.' }); }
    if (wanted.some((fid) => !inFolder.has(fid))) { await undo(); return reply(400, { error: 'Some files are no longer in the folder. Reload and try again.' }); }

    const lib = await ensureLibrary(token);
    // A snapshot for anyone browsing Drive. The dashboard reads the live credit by link id.
    const credit = creditSummary(creditFromRow(b));
    const target = lib.folders[cat.id]!;
    let n = (await listMedia(token, target)).length;
    const added = new Date();
    for (const fid of wanted) {
      const f = inFolder.get(fid)!;
      await fileInto(token, fid, folder, target, libraryFileName(cat, added, ++n, extensionFor({ name: f.name, mime: f.mimeType })),
        `Photo library · from volunteer ${String(b.name)} (send #${id}) · reviewed by ${me} · ${consent.note} · ` +
          `${credit} (as of ${new Date().toISOString().slice(0, 10)}; the current credit is on the dashboard's photo library page)`,
        { source: 'volunteer', batch: String(id), link: String(b.link_id), addedBy: me, recognizable: String(body.recognizable), children: String(body.children) });
    }
    // What was not kept goes with its folder to the trash (recoverable there for 30 days).
    await trashFile(token, folder);
    await db.execute({
      sql: `UPDATE volunteer_batches SET state = 'accepted', accepted_count = ?, note = ? WHERE id = ?`,
      args: [wanted.length, note || null, id],
    });
    return reply(200, { added: wanted.length, folderUrl: folderUrl(target), category: cat.folder });
  } catch (err) {
    console.error(`volunteer-links: review #${id}:`, err);
    await undo();
    return reply(502, { error: 'Could not reach the shared drive partway through. Check the folder and the library, then try again.' });
  }
}
