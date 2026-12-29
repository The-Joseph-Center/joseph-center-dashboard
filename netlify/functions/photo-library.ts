import { requireCapability, denial } from './_lib/verify-okta';
import { JSON_HEADERS } from './_lib/http';
import { turso } from './_lib/staff-directory';
import { driveAccessToken, driveConfigured } from './_lib/google-drive';
import type { Answers, MediaRef } from '../../src/lib/postBrief';
import {
  SHOT_CATEGORIES, category, libraryConsent, libraryFileName, countMedia,
} from '../../src/lib/photoLibrary';
import { libraryEligible, type QueueState } from '../../src/lib/postBriefQueue';
import { CREDIT_COLUMNS, creditFromRow, creditLines, creditSummary, type CreditLines } from '../../src/lib/photoCredit';
import {
  ensureLibrary, ensureTree, listMedia, getFile, fileInto, copyInto, extensionFor, folderUrl, type Library,
} from '../../src/lib/postBriefDrive';

/**
 * The "use any time" photo library in the shared drive.
 *
 *   GET                 each category: what it holds against its target
 *   GET ?brief=N        a brief's photos, and whether they may join the library
 *   POST {action:'add', category, files, recognizable, children}
 *                       files uploaded through the dashboard (they wait in
 *                       Incoming, like a brief's) are moved in and renamed
 *   POST {action:'from-brief', briefId, fileIds, category, confirmed}
 *                       a cleared brief's photos are COPIED in; the brief's
 *                       own folder is left as it was
 *
 * Consent is stricter than for a single post (see photoLibrary.ts), because a
 * library photo is reused for a year by whoever posts that day. What was
 * agreed is written onto each file, so it travels with the photo.
 */

const reply = (statusCode: number, body: unknown) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) });

let libCache: { lib: Library; at: number } | null = null;
async function library(token: string): Promise<Library> {
  if (libCache && Date.now() - libCache.at < 5 * 60_000) return libCache.lib;
  libCache = { lib: await ensureLibrary(token), at: Date.now() };
  return libCache.lib;
}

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
  if (!driveConfigured()) return reply(503, { error: 'The shared drive is not connected.' });

  let token: string;
  let lib: Library;
  try {
    token = await driveAccessToken();
    lib = await library(token);
  } catch (err) {
    console.error('photo-library: drive:', err);
    return reply(502, { error: 'Could not reach the shared drive. Try again in a moment.' });
  }

  // A brief, its photos, and whether they may be copied in.
  async function loadBrief(id: number) {
    const db = turso();
    const row = (await db.execute({ sql: 'SELECT state, answers, folder_id FROM post_briefs WHERE id = ?', args: [id] })).rows[0];
    if (!row) return null;
    const everCleared = Number((await db.execute({
      sql: `SELECT COUNT(*) AS n FROM post_brief_events WHERE brief_id = ? AND action = 'clear'`, args: [id],
    })).rows[0]!.n) > 0;
    const facts = { state: String(row.state) as QueueState, answers: JSON.parse(String(row.answers)) as Answers, everCleared };
    const folderId = row.folder_id == null ? null : String(row.folder_id);
    return { facts, folderId, eligible: libraryEligible(facts) };
  }

  // ─── Read ───────────────────────────────────────────────────────────────
  if (event.httpMethod === 'GET') {
    try {
      const briefParam = event.queryStringParameters?.brief;
      if (briefParam) {
        const b = await loadBrief(Number(briefParam));
        if (!b) return reply(404, { error: 'No such brief.' });
        const files = b.folderId ? (await listMedia(token, b.folderId)).filter((f) => /^(image|video)\//.test(f.mimeType)) : [];
        return reply(200, { eligible: b.eligible, files: files.map((f) => ({ id: f.id, name: f.name, mimeType: f.mimeType })) });
      }

      const lists = await Promise.all(SHOT_CATEGORIES.map((c) => listMedia(token, lib.folders[c.id]!)));

      // Volunteer photos carry their upload link's id; credit is read live from
      // the link, so a photographer's later change or opt-out applies everywhere.
      const linkIds = [...new Set(lists.flat().filter((f) => f.appProperties?.source === 'volunteer').map((f) => Number(f.appProperties?.link)).filter((n) => Number.isInteger(n) && n > 0))];
      const credits = new Map<number, { summary: string; lines: CreditLines | null }>();
      if (linkIds.length) {
        const rows = (await turso().execute({
          sql: `SELECT id, name, ${CREDIT_COLUMNS} FROM upload_links WHERE id IN (${linkIds.map(() => '?').join(',')})`,
          args: linkIds,
        })).rows;
        for (const r of rows) {
          const c = creditFromRow(r);
          credits.set(Number(r.id), { summary: creditSummary(c), lines: creditLines(c) });
        }
      }
      const creditFor = (f: { appProperties?: Record<string, string> }) =>
        f.appProperties?.source === 'volunteer' ? credits.get(Number(f.appProperties.link)) ?? null : null;

      const categories = SHOT_CATEGORIES.map((c, i) => ({
        id: c.id, folder: c.folder, shots: c.shots, caution: c.caution ?? null,
        target: { photos: c.photos, clips: c.clips },
        have: countMedia(lists[i]!),
        folderUrl: folderUrl(lib.folders[c.id]!),
        recent: lists[i]!.slice(0, 5).map((f) => ({ name: f.name, at: f.createdTime, credit: creditFor(f) })),
        // Every volunteer photo in the category, so a credit can be found by file name.
        volunteer: lists[i]!.filter((f) => f.appProperties?.source === 'volunteer').map((f) => ({ name: f.name, credit: creditFor(f) })),
      }));
      const waiting = await turso().execute(`SELECT COUNT(*) AS n FROM volunteer_batches WHERE state IN ('review', 'failed')`)
        .then((r) => Number(r.rows[0]!.n)).catch(() => 0);
      return reply(200, { rootUrl: folderUrl(lib.root), categories, volunteerWaiting: waiting });
    } catch (err) {
      console.error('photo-library: read:', err);
      return reply(502, { error: 'Could not read the library. Try again in a moment.' });
    }
  }

  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });
  let body: Record<string, unknown>;
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Bad request' }); }

  const cat = category(typeof body.category === 'string' ? body.category : '');
  if (!cat) return reply(400, { error: 'Pick a category.' });
  const target = lib.folders[cat.id]!;
  const now = new Date();

  try {
    // Numbering carries on from what is there.
    let n = (await listMedia(token, target)).length;

    // ─── Uploaded through the dashboard ───────────────────────────────────
    if (body.action === 'add') {
      const consent = libraryConsent(String(body.recognizable ?? ''), String(body.children ?? ''));
      if ('reason' in consent) return reply(400, { error: consent.reason });
      const files = Array.isArray(body.files) ? (body.files as MediaRef[]).slice(0, 50) : [];
      if (!files.length) return reply(400, { error: 'Add some photos or video first.' });

      const tree = await ensureTree(token);
      // A retry after a partial failure skips what already made it in.
      const todo: MediaRef[] = [];
      for (const ref of files) {
        if (typeof ref?.id !== 'string' || !/^[\w-]{10,200}$/.test(ref.id)) return reply(400, { error: 'A file could not be found.' });
        const f = await getFile(token, ref.id).catch(() => null);
        if (f?.appProperties?.uploadedBy === me && f.parents?.includes(target)) continue;
        if (!f || f.appProperties?.uploadedBy !== me || !f.parents?.includes(tree.incoming)) {
          return reply(400, { error: `“${ref.name || 'One of the files'}” could not be found. Remove it and upload it again.` });
        }
        todo.push(ref);
      }
      const names: string[] = [];
      for (const ref of todo) {
        const name = libraryFileName(cat, now, ++n, extensionFor({ name: ref.name ?? '', mime: ref.mime ?? '' }));
        await fileInto(token, ref.id, tree.incoming, target, name,
          `Photo library · added by ${me} · ${consent.note} · original name: ${ref.name || 'unknown'}`,
          { source: 'upload', addedBy: me, recognizable: String(body.recognizable), children: String(body.children) });
        names.push(name);
      }
      return reply(200, { added: names.length, names, folderUrl: folderUrl(target) });
    }

    // ─── Copied from a cleared brief ──────────────────────────────────────
    if (body.action === 'from-brief') {
      const id = Number(body.briefId);
      if (body.confirmed !== true) return reply(400, { error: 'Confirm the people in these can be posted again.' });
      const b = Number.isInteger(id) ? await loadBrief(id) : null;
      if (!b) return reply(404, { error: 'No such brief.' });
      if ('reason' in b.eligible) return reply(400, { error: b.eligible.reason });
      if (!b.folderId) return reply(400, { error: 'This brief has no folder.' });

      const inFolder = new Map((await listMedia(token, b.folderId)).map((f) => [f.id, f]));
      const wanted = Array.isArray(body.fileIds) ? (body.fileIds as unknown[]).filter((x): x is string => typeof x === 'string') : [];
      if (!wanted.length) return reply(400, { error: 'Pick at least one photo.' });
      const chosen = wanted.map((fid) => inFolder.get(fid));
      if (chosen.some((f) => !f)) return reply(400, { error: 'Some of those files are no longer in the brief’s folder. Reload and try again.' });

      const names: string[] = [];
      for (const f of chosen) {
        const name = libraryFileName(cat, now, ++n, extensionFor({ name: f!.name, mime: f!.mimeType }));
        await copyInto(token, f!.id, target, name,
          `Photo library · from post brief #${id} · added by ${me} · cleared to post; confirmed it can be posted again`,
          { source: 'brief', brief: String(id), addedBy: me });
        names.push(name);
      }
      await turso().execute({
        sql: `INSERT INTO post_brief_events (brief_id, by, action, note) VALUES (?, ?, 'library', ?)`,
        args: [id, me, `Added ${names.length} to ${cat.folder}`],
      }).catch((err) => console.error('photo-library: logging:', err));
      return reply(200, { added: names.length, names, folderUrl: folderUrl(target) });
    }

    return reply(400, { error: 'Unknown action.' });
  } catch (err) {
    console.error('photo-library: write:', err);
    return reply(502, { error: 'Could not reach the shared drive partway through. Check the folder, then try again for anything missing.' });
  }
}
