import { requireCapability, denial } from './_lib/verify-okta';
import { JSON_HEADERS } from './_lib/http';
import { turso } from './_lib/staff-directory';
import { driveAccessToken, driveConfigured } from './_lib/google-drive';
import { coffeeChatHandoff, suggestedSlots, type Answers, type MediaRef, type Postability } from '../../src/lib/postBrief';
import { suggestCategory } from '../../src/lib/photoLibrary';
import {
  ensureTree, filingPlan, fileBrief, folderLabel, locate, moveInto, childFolders, type Tree,
} from '../../src/lib/postBriefDrive';
import {
  ACTIONS, FOLDER_STATES, OPEN_STATES, answerLines, availableActions, checkFolder, decide, isFolderState, libraryEligible,
  isStuck, sortQueue, type BriefFacts, type CoffeeChatStatus, type FolderState, type QueueState,
} from '../../src/lib/postBriefQueue';

/**
 * The content team's queue of post briefs.
 *
 *   GET  ?view=open|done   the briefs, with what each one needs and its log
 *   POST { id, action, note }   applies one action (see postBriefQueue.ts)
 *
 * The rules — what may happen to a brief, and which need a note — live in
 * src/lib/postBriefQueue.ts and are tested there. This file only applies them:
 * the database first, then the matching move in the shared drive, so the
 * folder Metricool sees always says what the queue says. If the move fails,
 * the database change is undone and the person is told.
 */

const reply = (statusCode: number, body: unknown) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) });

// The tree changes only if someone renames or trashes its folders; a warm
// function can skip finding it again for a few minutes.
let treeCache: { tree: Tree; at: number } | null = null;
async function tree(token: string): Promise<Tree> {
  if (treeCache && Date.now() - treeCache.at < 5 * 60_000) return treeCache.tree;
  treeCache = { tree: await ensureTree(token), at: Date.now() };
  return treeCache.tree;
}

interface Row {
  id: number; submitted_by: string; submitted_at: number; answers: string; postability: string;
  state: QueueState; kind: string | null; event_date: string | null; folder_id: string | null;
  folder_url: string | null; note: string | null; updated_at: number | null; updated_by: string | null;
  claimed_by: string | null; claimed_at: number | null; coffee_chat: CoffeeChatStatus | null;
}

const COLUMNS = `id, submitted_by, submitted_at, answers, postability, state, kind, event_date, folder_id,
  folder_url, note, updated_at, updated_by, claimed_by, claimed_at, coffee_chat`;

const now = () => Math.floor(Date.now() / 1000);

function facts(r: Row, everCleared: boolean): BriefFacts {
  return {
    state: r.state,
    answers: JSON.parse(r.answers) as Answers,
    claimedBy: r.claimed_by,
    coffeeChat: r.coffee_chat,
    idleSeconds: now() - (r.updated_at ?? r.submitted_at),
    everCleared,
  };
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
  const db = turso();

  // ─── List ───────────────────────────────────────────────────────────────
  if (event.httpMethod === 'GET') {
    const view = event.queryStringParameters?.view === 'done' ? 'done' : 'open';
    const states = view === 'open' ? OPEN_STATES : (['posted', 'unused'] as const);
    const rows = (await db.execute({
      sql: `SELECT ${COLUMNS} FROM post_briefs WHERE state IN (${states.map(() => '?').join(',')})
            ORDER BY id DESC LIMIT 200`,
      args: [...states],
    })).rows as unknown as Row[];

    const counts = Object.fromEntries((await db.execute(
      `SELECT state, COUNT(*) AS n FROM post_briefs GROUP BY state`
    )).rows.map((r) => [String(r.state), Number(r.n)]));

    const ids = rows.map((r) => r.id);
    const events = ids.length ? (await db.execute({
      sql: `SELECT brief_id, at, by, action, note FROM post_brief_events
            WHERE brief_id IN (${ids.map(() => '?').join(',')}) ORDER BY at, id`,
      args: ids,
    })).rows : [];
    const log = new Map<number, { at: number; by: string; action: string; note: string | null }[]>();
    for (const e of events) {
      const k = Number(e.brief_id);
      if (!log.has(k)) log.set(k, []);
      log.get(k)!.push({ at: Number(e.at), by: String(e.by), action: String(e.action), note: e.note == null ? null : String(e.note) });
    }

    // Where each brief's folder really is. A failure here costs only the
    // check — the queue still loads.
    let where: Map<string, FolderState> | null = null;
    let driveProblem: string | null = null;
    if (rows.some((r) => r.folder_id)) {
      if (!driveConfigured()) driveProblem = 'The shared drive is not connected, so folders were not checked.';
      else {
        try {
          const token = await driveAccessToken();
          const t = await tree(token);
          where = new Map();
          const lists = await Promise.all(FOLDER_STATES.map((s) => childFolders(token, t[s])));
          FOLDER_STATES.forEach((s, i) => lists[i]!.forEach((id) => where!.set(id, s)));
        } catch (err) {
          console.error('post-brief-queue: checking folders:', err);
          driveProblem = 'Could not reach the shared drive, so folders were not checked.';
        }
      }
    }

    const briefs = sortQueue(rows.map((r) => {
      const history = log.get(r.id) ?? [];
      const f = facts(r, history.some((e) => e.action === 'clear'));
      const media = Array.isArray(f.answers.media) ? (f.answers.media as MediaRef[]) : [];
      return {
        id: r.id,
        state: r.state,
        eventDate: r.event_date,
        kind: r.kind,
        title: folderLabel(f.answers, r.id),
        submittedBy: r.submitted_by,
        submittedAt: r.submitted_at,
        updatedAt: r.updated_at,
        updatedBy: r.updated_by,
        claimedBy: r.claimed_by,
        claimedAt: r.claimed_at,
        folderUrl: r.folder_url,
        folder: where ? checkFolder(r.state, r.folder_id, where) : null,
        stuck: isStuck(f),
        failure: r.state === 'failed' ? r.note : null,
        postability: JSON.parse(r.postability) as Postability,
        lines: answerLines(f.answers),
        mediaCount: media.length,
        hasVideo: media.some((m) => m?.mime?.startsWith('video/')),
        slots: suggestedSlots(f.answers),
        coffeeChat: coffeeChatHandoff(f.answers),
        coffeeChatStatus: r.coffee_chat,
        actions: availableActions(f, me),
        // Whether its photos may be copied into the photo library, and where they likely go.
        library: libraryEligible(f).ok && r.folder_id ? { category: suggestCategory(f.answers.programs) } : null,
        log: history,
      };
    }));

    return reply(200, {
      view, briefs, counts, driveProblem,
      actions: Object.fromEntries(Object.values(ACTIONS).map((a) => [a.id, { label: a.label, notePrompt: a.notePrompt ?? null, noteRequired: a.noteRequired }])),
    });
  }

  // ─── Act ────────────────────────────────────────────────────────────────
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });

  let body: { id?: unknown; action?: unknown; note?: unknown };
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Bad request' }); }
  const id = Number(body.id);
  const action = typeof body.action === 'string' ? body.action : '';
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (!Number.isInteger(id) || id < 1) return reply(400, { error: 'Which brief?' });

  const row = (await db.execute({ sql: `SELECT ${COLUMNS} FROM post_briefs WHERE id = ?`, args: [id] })).rows[0] as unknown as Row | undefined;
  if (!row) return reply(404, { error: `There is no brief #${id}.` });
  const everCleared = Number((await db.execute({
    sql: `SELECT COUNT(*) AS n FROM post_brief_events WHERE brief_id = ? AND action = 'clear'`, args: [id],
  })).rows[0]!.n) > 0;

  const f = facts(row, everCleared);
  const d = decide(action, f, note);
  if ('reason' in d) return reply(400, { error: d.reason });

  // Taking over someone else's claim is allowed, and said out loud.
  const takeover = d.claim === 'set' && row.claimed_by && row.claimed_by !== me ? row.claimed_by : null;
  const logNote = [note, takeover ? `(took over from ${takeover})` : ''].filter(Boolean).join(' ') || null;

  // ── Refile: run the filing again, then record the outcome.
  if (action === 'refile') {
    if (!driveConfigured()) return reply(503, { error: 'The shared drive is not connected.' });
    try {
      const token = await driveAccessToken();
      const t = await tree(token);
      const plan = { ...filingPlan(f.answers, id), state: d.to as 'ready' | 'hold' };
      const media = Array.isArray(f.answers.media) ? (f.answers.media as MediaRef[]) : [];
      const filed = media.length ? await fileBrief(token, t, plan, id, row.submitted_by) : null;
      if (filed?.missing.length) {
        const why = `Still missing from Incoming: ${filed.missing.join(', ')}`;
        await db.execute({
          sql: `UPDATE post_briefs SET state = 'failed', note = ?, folder_id = ?, folder_url = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
          args: [why, filed.folderId, filed.folderUrl, now(), me, id],
        });
        await db.execute({ sql: `INSERT INTO post_brief_events (brief_id, by, action, note) VALUES (?, ?, 'refile', ?)`, args: [id, me, why] });
        return reply(502, { error: `${why}. Ask ${row.submitted_by} to send those again, or set this brief aside.` });
      }
      await db.execute({
        sql: `UPDATE post_briefs SET state = ?, note = NULL, folder_id = COALESCE(?, folder_id), folder_url = COALESCE(?, folder_url),
              updated_at = ?, updated_by = ? WHERE id = ?`,
        args: [d.to, filed?.folderId ?? null, filed?.folderUrl ?? null, now(), me, id],
      });
      await db.execute({ sql: `INSERT INTO post_brief_events (brief_id, by, action, note) VALUES (?, ?, 'refile', ?)`, args: [id, me, logNote] });
      return reply(200, { ok: true, state: d.to });
    } catch (err) {
      console.error(`post-brief-queue: refile #${id}:`, err);
      return reply(502, { error: 'Could not reach the shared drive. Nothing was changed — try again in a moment.' });
    }
  }

  // ── Everything else: the row first, guarded against a change made meanwhile.
  const to = d.to ?? row.state;
  const claimedBy = d.claim === 'set' ? me : d.claim === 'clear' ? null : row.claimed_by;
  const claimedAt = d.claim === 'set' ? now() : d.claim === 'clear' ? null : row.claimed_at;
  const updated = await db.execute({
    sql: `UPDATE post_briefs SET state = ?, claimed_by = ?, claimed_at = ?, coffee_chat = COALESCE(?, coffee_chat),
          updated_at = ?, updated_by = ? WHERE id = ? AND state = ? AND claimed_by IS ?`,
    args: [to, claimedBy, claimedAt, d.coffeeChat ?? null, now(), me, id, row.state, row.claimed_by],
  });
  if (!updated.rowsAffected) return reply(409, { error: 'Someone else just changed this brief. Reload to see what they did.' });

  // Then the folder, if the state has one and it changed.
  let warning: string | null = null;
  if (row.folder_id && to !== row.state && isFolderState(to)) {
    try {
      const token = await driveAccessToken();
      const t = await tree(token);
      const found = await locate(token, row.folder_id);
      const from = found?.parents.find((p) => FOLDER_STATES.some((s) => t[s] === p));
      if (!found || found.trashed || !from) {
        warning = 'Its folder is no longer where the queue left it (moved or in the trash), so only the queue was updated.';
      } else if (from !== t[to]) {
        await moveInto(token, row.folder_id, from, t[to]);
      }
    } catch (err) {
      console.error(`post-brief-queue: moving #${id}:`, err);
      // Undo, so the queue never says "posted" while the photos sit in "Ready".
      await db.execute({
        sql: `UPDATE post_briefs SET state = ?, claimed_by = ?, claimed_at = ?, coffee_chat = ?, updated_at = ?, updated_by = ? WHERE id = ?`,
        args: [row.state, row.claimed_by, row.claimed_at, row.coffee_chat, row.updated_at, row.updated_by, id],
      }).catch(() => {});
      return reply(502, { error: 'Could not move its folder in the shared drive, so nothing was changed. Try again in a moment.' });
    }
  }

  await db.execute({
    sql: `INSERT INTO post_brief_events (brief_id, by, action, note) VALUES (?, ?, ?, ?)`,
    args: [id, me, action, logNote],
  });
  return reply(200, { ok: true, state: to, warning });
}
