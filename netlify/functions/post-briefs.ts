import { requireCapability, denial } from './_lib/verify-okta';
import { JSON_HEADERS } from './_lib/http';
import { turso } from './_lib/staff-directory';
import { driveAccessToken, driveConfigured } from './_lib/google-drive';
import { checkAnswers, coffeeChatHandoff, type MediaRef } from '../../src/lib/postBrief';
import { ensureTree, filingPlan, getFile, fileBrief, folderLabel } from '../../src/lib/postBriefDrive';
import { answerLines } from '../../src/lib/postBriefQueue';
import { Resend } from 'resend';
import { newBriefEmail } from './_lib/post-brief-email';

/**
 * Receives a post brief and files its media in the shared drive.
 *
 * Order, and why:
 *   1. The answers are checked as the server must — nothing from the browser
 *      is trusted (checkAnswers drops unknown and hidden answers).
 *   2. Every file must be an upload sitting in Incoming that THIS person sent.
 *      Without that, a brief could name someone else's photos.
 *   3. The brief is recorded first, which gives it its number — the number is
 *      part of the folder name, tying the two together.
 *   4. Its folder is created in "Ready to post" or "On hold — check first",
 *      and the files are moved in and renamed.
 *
 * If step 4 fails, the brief is kept and marked failed rather than lost, and
 * the files are still safe in Incoming with their sender recorded on them.
 *
 *   5. The content team is emailed — success or failure — so a story never
 *      waits in the queue unnoticed. The email is sent last and its failure
 *      is only logged: the brief is already saved, and telling the sender it
 *      failed would make them send it twice.
 */

const QUEUE_URL = 'https://dashboard.josephcentergj.com/story/queue';

/**
 * Who hears about new briefs: POST_BRIEF_NOTIFY_TO, a comma-separated list,
 * or else the person who builds the posts — at the org address, never a
 * personal one.
 */
function recipients(): string[] {
  const list = (process.env.POST_BRIEF_NOTIFY_TO ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : ['ephifer@josephcentergj.com'];
}

async function notify(o: {
  id: number; state: 'ready' | 'hold' | 'failed'; answers: Parameters<typeof answerLines>[0]; sender: string;
  postability: ReturnType<typeof filingPlan>['postability']; folderUrl: string | null;
  coffeeChat: ReturnType<typeof coffeeChatHandoff>; mediaCount: number;
}) {
  if (!process.env.RESEND_API_KEY) { console.error('post-briefs: email not configured; no notification sent'); return; }
  try {
    const mail = newBriefEmail({
      id: o.id, state: o.state, title: folderLabel(o.answers, o.id), sender: o.sender,
      postability: o.postability, lines: answerLines(o.answers), mediaCount: o.mediaCount,
      coffeeChat: o.coffeeChat, folderUrl: o.folderUrl, queueUrl: QUEUE_URL,
    });
    const from = process.env.QUOTE_REVIEW_FROM_EMAIL || 'no-reply@josephcentergj.com';
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: `The Joseph Center Dashboard <${from}>`,
      to: recipients(),
      replyTo: o.sender,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
    if (error) console.error(`post-briefs: notifying about #${o.id}:`, error);
  } catch (err) {
    console.error(`post-briefs: notifying about #${o.id}:`, err);
  }
}

function reply(statusCode: number, body: unknown) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

export async function handler(event: {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
}) {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });

  const auth = await requireCapability(event.headers, 'postBrief');
  if (!auth.ok) return denial(auth);
  if (!auth.email) return reply(403, { error: 'Your sign-in carries no email address.' });
  const sender = auth.email.toLowerCase();

  let body: { answers?: unknown };
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Bad request' }); }

  const checked = checkAnswers(body.answers);
  if (!checked.ok) return reply(400, { error: 'Some answers need another look.', problems: checked.problems });
  const answers = checked.answers;
  const media = Array.isArray(answers.media) ? (answers.media as MediaRef[]) : [];

  if (media.length && !driveConfigured()) {
    return reply(503, { error: 'Photo uploads are not set up yet. Remove the photos, send the brief, and mention you have them.' });
  }

  // 2. The files are real, waiting in Incoming, and this person's.
  let token = '';
  let tree: Awaited<ReturnType<typeof ensureTree>> | null = null;
  if (media.length) {
    try {
      token = await driveAccessToken();
      tree = await ensureTree(token);
      for (const ref of media) {
        const f = await getFile(token, ref.id).catch(() => null);
        const mine = f?.appProperties?.uploadedBy === sender;
        const waiting = f?.parents?.includes(tree.incoming);
        if (!f || !mine || !waiting) {
          return reply(400, {
            error: `“${ref.name || 'One of the files'}” could not be found. Remove it and upload it again.`,
            problems: [{ id: 'media', message: 'A file could not be found.' }],
          });
        }
      }
    } catch (err) {
      console.error('post-briefs: checking files:', err);
      return reply(502, { error: 'Could not reach the shared drive. Your answers are still here — try again in a moment.' });
    }
  }

  // 3. Record it.
  const db = turso();
  let id: number;
  try {
    const kind = typeof answers.kind === 'string' ? answers.kind : null;
    const eventDate = typeof answers.eventDate === 'string' ? answers.eventDate : null;
    const plan0 = filingPlan(answers, 0);
    const r = await db.execute({
      sql: `INSERT INTO post_briefs (submitted_by, answers, postability, state, kind, event_date)
            VALUES (?, ?, ?, 'filing', ?, ?) RETURNING id`,
      args: [sender, JSON.stringify(answers), JSON.stringify(plan0.postability), kind, eventDate],
    });
    id = Number(r.rows[0]!.id);
  } catch (err) {
    console.error('post-briefs: insert:', err);
    return reply(500, { error: 'Could not save the brief. Your answers are still here — try again in a moment.' });
  }

  const plan = filingPlan(answers, id);
  const handoff = coffeeChatHandoff(answers);

  // 4. File the media. A brief with no photos has no folder.
  let folderUrl: string | null = null;
  try {
    if (media.length && tree) {
      // The same routine the queue's "Try filing again" runs, so a retry
      // finishes exactly what this started.
      const filed = await fileBrief(token, tree, plan, id, sender);
      folderUrl = filed.folderUrl;
      // Record the folder before anything else can fail, so a retry finds it.
      await db.execute({
        sql: `UPDATE post_briefs SET folder_id = ?, folder_url = ? WHERE id = ?`,
        args: [filed.folderId, folderUrl, id],
      });
      if (filed.missing.length) throw new Error(`Not found in Incoming: ${filed.missing.join(', ')}`);
      await db.execute({
        sql: `UPDATE post_briefs SET state = ?, updated_at = unixepoch() WHERE id = ?`,
        args: [plan.state, id],
      });
    } else {
      await db.execute({
        sql: `UPDATE post_briefs SET state = ?, updated_at = unixepoch() WHERE id = ?`,
        args: [plan.state, id],
      });
    }
  } catch (err) {
    console.error(`post-briefs: filing #${id}:`, err);
    await db.execute({
      sql: `UPDATE post_briefs SET state = 'failed', note = ?, updated_at = unixepoch() WHERE id = ?`,
      args: [String((err as Error)?.message ?? err).slice(0, 500), id],
    }).catch(() => {});
    await notify({ id, state: 'failed', answers, sender, postability: plan.postability, folderUrl,
      coffeeChat: handoff, mediaCount: media.length });
    return reply(502, {
      id,
      error: `Your brief is saved as #${id}, but its photos could not be put in their folder. They are safe in the shared drive and will be filed by hand.`,
    });
  }

  await notify({ id, state: plan.state, answers, sender, postability: plan.postability, folderUrl,
    coffeeChat: handoff, mediaCount: media.length });
  return reply(200, { id, state: plan.state, folderUrl, postability: plan.postability, coffeeChat: handoff });
}
