import { Resend } from 'resend';
import { JSON_HEADERS } from './_lib/http';
import { turso } from './_lib/staff-directory';
import { driveAccessToken, driveConfigured } from './_lib/google-drive';
import { ourOrigin } from './_lib/origins';
import { contentTeamRecipients, NOTIFY_FROM } from './_lib/content-team';
import { volunteerBatchEmail } from './_lib/volunteer-upload-email';
import type { MediaRef } from '../../src/lib/postBrief';
import {
  LINK_STATUS_TEXT, MAX_FILES_PER_SEND, batchFileName, batchFolderName, checkSend, hashSecret, linkStatus,
  looksLikeSecret, uploaderTag, type VolunteerSend,
} from '../../src/lib/volunteerUpload';
import {
  createFolder, ensureReview, ensureTree, extensionFor, fileInto, getFile, startUpload,
} from '../../src/lib/postBriefDrive';
import { CREDIT_COLUMNS, checkCreditInput, creditFromRow, linkStatusAfterSave } from '../../src/lib/photoCredit';

/**
 * The volunteer photographers' upload page talks to this. NO SIGN-IN: the
 * caller proves who they are with the secret from their personal link,
 * checked on every request. Everything is POST so the secret never sits in a
 * URL or a log line.
 *
 *   { t, action: 'hello' }    who the link is for, whether it still works, and their credit
 *   { t, action: 'credit', choice, name?, url?, instagram? }   how they want to be credited
 *   { t, action: 'start', name, mime, size }   one upload session into Incoming
 *   { t, action: 'submit', files, category, takenOn, about, recognizable, children }
 *
 * The most a link can do is put files into "Volunteer uploads — review
 * first". A link counts files as uploads START, so even abandoned uploads use
 * up its allowance.
 */

const reply = (statusCode: number, body: unknown) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) });
const MAX_BYTES = 2 * 1024 ** 3;
const MEDIA_EXT = /\.(jpe?g|png|heic|heif|webp|gif|mov|mp4|m4v|webm|3gp)$/i;
const REVIEW_URL = 'https://dashboard.josephcentergj.com/library/volunteers';
const now = () => Math.floor(Date.now() / 1000);
const denverToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver' }).format(new Date());

interface Link { id: number; name: string; email: string | null; expires_at: number; revoked_at: number | null; max_files: number; used_files: number; [k: string]: unknown }

export async function handler(event: { httpMethod: string; headers: Record<string, string | undefined>; body: string | null }) {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });

  let body: Record<string, unknown>;
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Bad request' }); }
  if (!looksLikeSecret(body.t)) return reply(404, { error: 'This link is not valid. Check you copied all of it.' });

  const db = turso();
  const link = (await db.execute({
    sql: `SELECT id, name, email, expires_at, revoked_at, max_files, used_files, ${CREDIT_COLUMNS} FROM upload_links WHERE token_hash = ?`,
    args: [await hashSecret(body.t)],
  })).rows[0] as unknown as Link | undefined;
  if (!link) return reply(404, { error: 'This link is not valid. Check you copied all of it.' });

  const status = linkStatus({ expiresAt: link.expires_at, revokedAt: link.revoked_at, maxFiles: link.max_files, usedFiles: link.used_files }, now());
  const firstName = link.name.split(/\s+/)[0];
  const credit = creditFromRow(link);

  if (body.action === 'hello') {
    return reply(200, {
      name: firstName, status, message: status === 'active' ? null : LINK_STATUS_TEXT[status],
      expiresAt: link.expires_at, filesLeft: Math.max(0, link.max_files - link.used_files),
      credit: { choice: credit.choice, name: credit.name, url: credit.url, instagram: credit.instagram, linkStatus: credit.linkStatus },
    });
  }

  // ─── Credit ───────────────────────────────────────────────────────────────
  // Allowed on an expired or full link too, so a photographer can always change
  // how they are credited, or opt out, for photos already sent. Not once revoked.
  if (body.action === 'credit') {
    if (status === 'revoked') return reply(403, { error: LINK_STATUS_TEXT.revoked });
    const checked = checkCreditInput(body, link.name);
    if ('reason' in checked) return reply(400, { error: checked.reason });
    const c = checked.credit;
    const linkState = linkStatusAfterSave(credit, c);
    const keepReview = linkState !== null && linkState === credit.linkStatus;
    await db.execute({
      sql: `UPDATE upload_links SET credit_choice = ?, credit_name = ?, credit_url = ?, credit_instagram = ?, credit_updated_at = ?,
              credit_link_status = ?${keepReview ? '' : ', credit_link_reviewed_by = NULL, credit_link_reviewed_at = NULL'} WHERE id = ?`,
      args: [c.choice, c.choice === 'credit' ? c.name : null, c.url, c.instagram, now(), linkState, link.id],
    });
    return reply(200, { credit: { ...c, linkStatus: linkState } });
  }
  if (status !== 'active') return reply(403, { error: LINK_STATUS_TEXT[status] });
  if (!driveConfigured()) return reply(503, { error: 'Uploads are not available right now. Please try again later.' });

  const tag = uploaderTag(link.id);

  // ─── One upload ───────────────────────────────────────────────────────────
  if (body.action === 'start') {
    const origin = ourOrigin(event.headers);
    if (!origin) return reply(403, { error: 'Uploads can only be started from the upload page.' });
    const name = typeof body.name === 'string' ? body.name.slice(0, 200) : '';
    const mime = typeof body.mime === 'string' ? body.mime.slice(0, 100) : '';
    const size = typeof body.size === 'number' && Number.isInteger(body.size) ? body.size : -1;
    if (size <= 0 || size > MAX_BYTES) return reply(400, { error: 'That file is empty or larger than 2 GB.' });
    if (!(/^(image|video)\//.test(mime) || (!mime && MEDIA_EXT.test(name)))) return reply(400, { error: 'Only photos and videos, please.' });

    // Count it before starting, atomically, so the limit holds under parallel uploads.
    const counted = await db.execute({
      sql: 'UPDATE upload_links SET used_files = used_files + 1, last_used_at = ? WHERE id = ? AND used_files < max_files',
      args: [now(), link.id],
    });
    if (!counted.rowsAffected) return reply(403, { error: LINK_STATUS_TEXT.full });
    try {
      const token = await driveAccessToken();
      const tree = await ensureTree(token);
      const uploadUrl = await startUpload(token, { incoming: tree.incoming, origin, name: name || 'upload', mime, size, uploadedBy: tag });
      return reply(200, { uploadUrl });
    } catch (err) {
      console.error('volunteer-upload: start:', err);
      return reply(502, { error: 'Could not start the upload. Try again in a moment.' });
    }
  }

  // ─── The send ─────────────────────────────────────────────────────────────
  if (body.action === 'submit') {
    if (!credit.choice) return reply(400, { error: 'Tell us how you would like to be credited first (at the top of the page).' });
    const checked = checkSend(body, denverToday());
    if ('reason' in checked) return reply(400, { error: checked.reason });
    const send: VolunteerSend = checked.send;
    const files = Array.isArray(body.files) ? (body.files as MediaRef[]) : [];
    if (!files.length) return reply(400, { error: 'Add some photos or video first.' });
    if (files.length > MAX_FILES_PER_SEND) return reply(400, { error: `Up to ${MAX_FILES_PER_SEND} files at a time, please.` });

    let token: string;
    let incoming: string;
    try {
      token = await driveAccessToken();
      incoming = (await ensureTree(token)).incoming;
      for (const ref of files) {
        if (typeof ref?.id !== 'string' || !/^[\w-]{10,200}$/.test(ref.id)) return reply(400, { error: 'A file could not be found. Remove it and upload it again.' });
        const f = await getFile(token, ref.id).catch(() => null);
        if (!f || f.appProperties?.uploadedBy !== tag || !f.parents?.includes(incoming)) {
          return reply(400, { error: `“${ref.name || 'One of the files'}” could not be found. Remove it and upload it again.` });
        }
      }
    } catch (err) {
      console.error('volunteer-upload: checking files:', err);
      return reply(502, { error: 'Could not reach the shared drive. Your photos are uploaded — try sending again in a moment.' });
    }

    const id = Number((await db.execute({
      sql: `INSERT INTO volunteer_batches (link_id, taken_on, category, about, recognizable, children, state, file_count)
            VALUES (?, ?, ?, ?, ?, ?, 'filing', ?) RETURNING id`,
      args: [link.id, send.takenOn, send.category, send.about || null, send.recognizable, send.children, files.length],
    })).rows[0]!.id);

    let failed = false;
    try {
      const folder = await createFolder(token, await ensureReview(token), batchFolderName(send, link.name, id),
        `Volunteer photos #${id} from ${link.name}. Not reviewed — do not post from here.`);
      await db.execute({ sql: 'UPDATE volunteer_batches SET folder_id = ? WHERE id = ?', args: [folder, id] });
      for (const [i, ref] of files.entries()) {
        await fileInto(token, ref.id, incoming, folder, batchFileName(send, link.name, i, extensionFor({ name: ref.name ?? '', mime: ref.mime ?? '' })),
          `Volunteer photos #${id} from ${link.name} · original name: ${ref.name || 'unknown'} · NOT REVIEWED`);
      }
      await db.execute({ sql: `UPDATE volunteer_batches SET state = 'review' WHERE id = ?`, args: [id] });
    } catch (err) {
      failed = true;
      console.error(`volunteer-upload: filing #${id}:`, err);
      await db.execute({
        sql: `UPDATE volunteer_batches SET state = 'failed', note = ? WHERE id = ?`,
        args: [String((err as Error)?.message ?? err).slice(0, 500), id],
      }).catch(() => {});
    }

    // Tell the content team either way. A failed email is logged, never reported to the volunteer.
    if (process.env.RESEND_API_KEY) {
      try {
        const mail = volunteerBatchEmail({ batchId: id, volunteer: link.name, send, fileCount: files.length, failed, reviewUrl: REVIEW_URL });
        const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
          from: NOTIFY_FROM(), to: contentTeamRecipients(), ...(link.email ? { replyTo: link.email } : {}),
          subject: mail.subject, html: mail.html, text: mail.text,
        });
        if (error) console.error(`volunteer-upload: notifying #${id}:`, error);
      } catch (err) { console.error(`volunteer-upload: notifying #${id}:`, err); }
    }

    // The volunteer's photos are safe either way; a filing failure is ours to fix.
    return reply(200, { id, firstName });
  }

  return reply(400, { error: 'Unknown action.' });
}
