import { Resend } from 'resend';
import { requireCapability, denial } from './_lib/verify-okta';
import { turso } from './_lib/staff-directory';
import { JSON_HEADERS } from './_lib/http';
import { fetchExternalGifts, EXTERNAL_SOURCES } from './_lib/external-gifts';
import { thankYouEmail, DEFAULT_THANKYOU_MESSAGE } from './_lib/thankyou-email';
import { BRAND } from './_lib/email-shared';
import { buildRecipients, summarizeRecipients, isReachable, redactEmail } from '../../src/lib/thankYou';

/**
 * The year-end thank-you to people who gave through an outside platform.
 *
 * Why this exists: 204 gifts arrived through Colorado Gives in 2026 and the
 * only thing any of those donors ever received from the organization was the
 * platform's automatic receipt. The platform's own donor-appreciation guide
 * says to thank within two days and to put no ask in it. We are months late on
 * the first half; this is at least the second half.
 *
 * ─── The three rules this endpoint enforces ───────────────────────────────
 *
 * 1. **Nobody is thanked twice.** Every send writes a row keyed
 *    (campaign, recipient_key) before the next chunk is requested, and the
 *    recipient list is rebuilt from the ledger minus that table every time. A
 *    second thank-you stops reading as gratitude and starts reading as a
 *    mailing list.
 *
 * 2. **Nothing goes out without an explicit confirmation**, and the preview
 *    that a person approves is produced by the same code that does the
 *    sending — buildRecipients — so the two cannot disagree.
 *
 * 3. **The work is chunked by the caller.** A Netlify function has ten seconds
 *    and there are 164 reachable people; one request cannot do it. Each POST
 *    sends at most CHUNK and reports what is left, so a timeout costs one
 *    chunk rather than the record of the whole run.
 *
 *   GET  ?source=&year=&campaign=       who would be written to, and who not
 *   POST { ..., confirm:'yes' }         send one chunk
 *   POST { ..., testEmail }             send one sample, to that address only
 */

const resend = new Resend(process.env.RESEND_API_KEY);

/** One Resend batch call's worth, comfortably inside the function timeout. */
const CHUNK = 50;
const MAX_CHUNK = 100;

/** A year's window in Denver. Both boundaries are 1 January, always MST. */
const MST_OFFSET = 7 * 3600;
const yearWindow = (y: number) => ({
  start: Math.floor(Date.UTC(y, 0, 1) / 1000) + MST_OFFSET,
  end: Math.floor(Date.UTC(y + 1, 0, 1) / 1000) + MST_OFFSET,
});

function json(statusCode: number, body: unknown) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

/**
 * Who it comes from.
 *
 * A thank-you from `no-reply@` is a contradiction, so the reply address is a
 * real inbox and is never the sending identity.
 */
function envelope() {
  const from = process.env.THANKYOU_FROM_EMAIL
    || process.env.DONATION_FROM_EMAIL
    || `${BRAND.name} <no-reply@josephcentergj.com>`;
  const replyTo = process.env.THANKYOU_REPLY_TO_EMAIL
    || process.env.DONATION_REPLY_TO_EMAIL
    || BRAND.email;
  return { from: from.includes('<') ? from : `${BRAND.name} <${from}>`, replyTo };
}

async function alreadyThanked(campaign: string): Promise<Set<string>> {
  const r = await turso().execute({
    sql: 'SELECT recipient_key FROM thankyou_sends WHERE campaign = ?',
    args: [campaign],
  });
  return new Set(r.rows.map((x) => String((x as Record<string, unknown>).recipient_key)));
}

export const handler = async (event: {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  queryStringParameters?: Record<string, string | undefined> | null;
  body?: string | null;
}) => {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: JSON_HEADERS, body: '' };

  // Same capability as the donor data itself — this reads names, addresses and
  // amounts, and then writes to those people.
  const auth = await requireCapability(event.headers, 'taxData');
  if (!auth.ok) return denial(auth);

  const q = event.queryStringParameters ?? {};
  const body = event.httpMethod === 'POST' ? JSON.parse(event.body || '{}') : {};

  const source = String(q.source ?? body.source ?? 'colorado-gives');
  if (!EXTERNAL_SOURCES[source]) return json(400, { error: `unknown source "${source}"` });
  const year = Number(q.year ?? body.year ?? new Date().getFullYear());
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return json(400, { error: 'year is out of range' });
  }
  const campaign = String(q.campaign ?? body.campaign ?? `${source}-${year}`);

  const { start, end } = yearWindow(year);
  const gifts = await fetchExternalGifts(turso(), { start, end, source });
  const done = await alreadyThanked(campaign);
  const { recipients, skipped } = buildRecipients(gifts, { alreadyThanked: done });
  const channelLabel = EXTERNAL_SOURCES[source]!;

  // ─── Preview ────────────────────────────────────────────────────────────
  if (event.httpMethod === 'GET') {
    return json(200, {
      source, channelLabel, year, campaign,
      giftsInYear: gifts.length,
      summary: summarizeRecipients(recipients),
      skipped,
      alreadySent: done.size,
      defaultMessage: DEFAULT_THANKYOU_MESSAGE,
      from: envelope().from,
      replyTo: envelope().replyTo,
      configured: Boolean(process.env.RESEND_API_KEY),
      // Redacted, and only a handful: this screen is a check that the list
      // looks right, not a donor export.
      preview: recipients.slice(0, 8).map((r) => ({
        email: redactEmail(r.email),
        greetingName: r.greetingName,
        giftCount: r.giftCount,
        totalCents: r.totalCents,
      })),
    });
  }

  if (event.httpMethod !== 'POST') return json(405, { error: 'method not allowed' });
  if (!process.env.RESEND_API_KEY) return json(500, { error: 'RESEND_API_KEY is not configured' });

  const message = String(body.message ?? DEFAULT_THANKYOU_MESSAGE).trim();
  if (!message) return json(400, { error: 'the message paragraph cannot be empty' });
  const senderName = String(body.senderName ?? '').trim();
  if (!senderName) return json(400, { error: 'senderName is required — this is signed by a person' });
  const senderTitle = body.senderTitle ? String(body.senderTitle).trim() : null;
  const { from, replyTo } = envelope();

  const render = (greetingName: string, giftCount: number, totalCents: number) =>
    thankYouEmail({ greetingName, giftCount, totalCents, year, channelLabel, message, senderName, senderTitle });

  // ─── Test send ──────────────────────────────────────────────────────────
  // Goes to one address and nowhere else. If that address happens to belong to
  // a donor it is logged as 'test', so the real run skips them rather than
  // sending a second copy.
  if (body.testEmail) {
    const to = String(body.testEmail).trim().toLowerCase();
    if (!isReachable(to)) return json(400, { error: 'testEmail is not a deliverable address' });
    const sample = recipients[0];
    const r = render(sample?.greetingName ?? 'Sam', sample?.giftCount ?? 1, sample?.totalCents ?? 5000);
    try {
      const sent = await resend.emails.send({ from, replyTo, to: [to], subject: r.subject, html: r.html, text: r.text });
      if (sent.error) return json(502, { error: sent.error.message });
      const match = recipients.find((x) => x.email === to);
      if (match) {
        await turso().execute({
          sql: `INSERT INTO thankyou_sends (campaign, recipient_key, sent_by, email, donor_name, gift_count, total_cents, status, provider_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, 'test', ?)
                ON CONFLICT(campaign, recipient_key) DO NOTHING`,
          args: [campaign, to, auth.email, to, match.name, match.giftCount, match.totalCents, sent.data?.id ?? ''],
        });
      }
      return json(200, { test: true, to: redactEmail(to), loggedAsDonor: Boolean(match), subject: r.subject });
    } catch (err) {
      return json(502, { error: err instanceof Error ? err.message : String(err) });
    }
  }

  // ─── Real send ──────────────────────────────────────────────────────────
  if (body.confirm !== 'yes') {
    return json(400, { error: 'confirm must be "yes" — this writes to real donors' });
  }
  const limit = Math.min(Math.max(Number(body.limit) || CHUNK, 1), MAX_CHUNK);
  const batch = recipients.slice(0, limit);
  if (!batch.length) {
    return json(200, { sent: 0, failed: 0, remaining: 0, done: true });
  }

  const payload = batch.map((r) => {
    const m = render(r.greetingName, r.giftCount, r.totalCents);
    return { from, replyTo, to: [r.email], subject: m.subject, html: m.html, text: m.text };
  });

  let ids: (string | undefined)[] = [];
  let sendError = '';
  try {
    const res = await resend.batch.send(payload);
    if (res.error) sendError = res.error.message;
    else ids = (res.data?.data ?? []).map((d: { id?: string }) => d?.id);
  } catch (err) {
    sendError = err instanceof Error ? err.message : String(err);
  }

  // Recorded either way. A failure that is not written down is a failure that
  // gets retried blindly on the next chunk.
  const stmts = batch.map((r, i) => ({
    sql: `INSERT INTO thankyou_sends (campaign, recipient_key, sent_by, email, donor_name, gift_count, total_cents, status, error, provider_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(campaign, recipient_key) DO UPDATE SET
            status = excluded.status, error = excluded.error, provider_id = excluded.provider_id`,
    args: [campaign, r.email, auth.email, r.email, r.name, r.giftCount, r.totalCents,
           sendError ? 'failed' : 'sent', sendError, ids[i] ?? ''],
  }));
  await turso().batch(stmts, 'write');

  const remaining = recipients.length - batch.length;
  return json(sendError ? 502 : 200, {
    sent: sendError ? 0 : batch.length,
    failed: sendError ? batch.length : 0,
    error: sendError || undefined,
    remaining,
    done: remaining === 0,
  });
};
