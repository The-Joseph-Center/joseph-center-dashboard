/**
 * Credit for volunteer photographers.
 *
 * Credit, and a link to their other work, is what JC can offer a new volunteer
 * photographer. So:
 *
 * - **The photographer sets it**, on their own upload page: how they are named,
 *   an optional website, an optional Instagram handle, or "don't credit me".
 *   Nobody on staff guesses at a handle, and opting out is respected.
 * - **A link is approved once by staff** before it is ever used, because it
 *   goes out under JC's name. Changing the link or handle puts it back to
 *   "waiting". Until it is approved, the credit is the name alone.
 * - **It is looked up live**, not copied onto each photo. Every library photo
 *   from a volunteer carries its upload link's id, so a later change or
 *   opt-out applies to every photo they ever sent.
 * - **It goes in the caption, never on the image.** A watermark competes with
 *   the subject, is cropped in the grid, and makes the photo less reusable.
 *
 * The per-platform format lives here, once; the photo library page shows the
 * ready-to-paste lines. Pure: no database, no Drive. Tests in
 * test/photo-credit.test.ts.
 */
import { BANNED_LINK_PATTERNS } from './socialStandards.ts';

export type CreditChoice = 'credit' | 'none';
export type CreditLinkStatus = 'pending' | 'approved' | 'rejected';

export interface PhotoCredit {
  /** null until the photographer has answered. */
  choice: CreditChoice | null;
  name: string;
  url: string | null;
  /** Without the @. */
  instagram: string | null;
  /** Covers the url and the handle together. Null when there is neither. */
  linkStatus: CreditLinkStatus | null;
}

export const CREDIT_NAME_MAX = 80;
const URL_MAX = 200;

/** Shorteners hide where a link goes. A credit link must show its destination. */
const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'is.gd', 'linktr.ee/s/'];

/**
 * Tidy and check a website link. Accepts "ravenphoto.com" or a full URL;
 * returns the https form, or a reason it can't be used.
 */
export function normalizeCreditUrl(raw: string): { url: string } | { reason: string } {
  let s = raw.trim();
  if (!s) return { reason: 'empty' };
  if (s.length > URL_MAX) return { reason: 'That link is too long.' };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return { reason: 'That link does not look right. Try copying it from your browser.' };
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { reason: 'Use a web link (https://…).' };
  if (u.username || u.password) return { reason: 'That link does not look right. Try copying it from your browser.' };
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname)) return { reason: 'That link does not look right. Try copying it from your browser.' };
  const host = u.hostname.replace(/^www\./, '').toLowerCase();
  if (SHORTENERS.some((s) => `${host}${u.pathname}`.startsWith(s))) return { reason: 'Please use the full link rather than a shortened one.' };
  if (host === 'instagram.com') return { reason: 'Put your Instagram handle in the Instagram box instead.' };
  if (BANNED_LINK_PATTERNS.some((p) => u.href.toLowerCase().includes(p.pattern.toLowerCase()))) return { reason: 'We cannot use that link.' };
  u.protocol = 'https:';
  u.hash = '';
  // Tracking parameters say nothing about the photographer's work.
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|igshid|gclid)/i.test(k)) u.searchParams.delete(k);
  const href = u.href.replace(/\/$/, '');
  return { url: href };
}

/** Accepts "@raven.photo", "raven.photo" or an instagram.com profile link. */
export function normalizeInstagram(raw: string): { handle: string } | { reason: string } {
  let s = raw.trim();
  if (!s) return { reason: 'empty' };
  const m = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([^/?#]+)/i.exec(s);
  if (m) s = m[1] ?? '';
  s = s.replace(/^@/, '');
  if (!/^[A-Za-z0-9._]{1,30}$/.test(s) || /^\.|\.$|\.\./.test(s)) return { reason: 'That Instagram handle does not look right. It is the name after the @.' };
  return { handle: s.toLowerCase() };
}

/** What the photographer sent from their page, checked. */
export function checkCreditInput(
  input: Record<string, unknown>,
  fallbackName: string,
): { credit: Omit<PhotoCredit, 'linkStatus'> } | { reason: string } {
  const choice = input.choice;
  if (choice !== 'credit' && choice !== 'none') return { reason: 'Choose whether you would like to be credited.' };
  if (choice === 'none') return { credit: { choice, name: fallbackName, url: null, instagram: null } };
  const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : '';
  if (!name) return { reason: 'Tell us the name to credit.' };
  if (name.length > CREDIT_NAME_MAX) return { reason: `Keep the name under ${CREDIT_NAME_MAX} characters.` };
  if (/https?:|www\.|@/.test(name)) return { reason: 'Put links and handles in their own boxes, and just your name here.' };
  let url: string | null = null;
  if (typeof input.url === 'string' && input.url.trim()) {
    const r = normalizeCreditUrl(input.url);
    if ('reason' in r) return r;
    url = r.url;
  }
  let instagram: string | null = null;
  if (typeof input.instagram === 'string' && input.instagram.trim()) {
    const r = normalizeInstagram(input.instagram);
    if ('reason' in r) return r;
    instagram = r.handle;
  }
  return { credit: { choice, name, url, instagram } };
}

/**
 * The link status after the photographer saves. A new or changed link or
 * handle waits for staff again; an unchanged one keeps its approval.
 */
export function linkStatusAfterSave(
  before: { url: string | null; instagram: string | null; linkStatus: CreditLinkStatus | null },
  after: { url: string | null; instagram: string | null },
): CreditLinkStatus | null {
  if (!after.url && !after.instagram) return null;
  if (before.url === after.url && before.instagram === after.instagram && before.linkStatus) return before.linkStatus;
  return 'pending';
}

/** "ravenphoto.com/portfolio" — the link as a person would say it. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
}

export interface CreditLines {
  facebook: string;
  linkedin: string;
  instagram: string;
}

/**
 * The credit to paste into a caption, per platform, or null when the
 * photographer asked not to be credited or has not answered yet.
 *
 * Facebook and LinkedIn make links clickable, so the website goes there.
 * Instagram does not link URLs in captions, so a handle tag is the useful
 * credit there; without one, the name alone. Unapproved links are left out.
 */
export function creditLines(c: PhotoCredit): CreditLines | null {
  if (c.choice !== 'credit') return null;
  const approved = c.linkStatus === 'approved';
  const url = approved && c.url ? ` · ${displayUrl(c.url)}` : '';
  const named = `📷 Photo: ${c.name}`;
  return {
    facebook: `${named}${url}`,
    linkedin: `${named}${url}`,
    instagram: approved && c.instagram ? `📷 Photo: @${c.instagram}` : named,
  };
}

/** One line for a reviewer or a Drive description: what the photographer chose, and the link's state. */
export function creditSummary(c: PhotoCredit): string {
  if (c.choice === null) return 'Not answered yet';
  if (c.choice === 'none') return 'Asked not to be credited';
  const links = [c.url && displayUrl(c.url), c.instagram && `@${c.instagram}`].filter(Boolean).join(', ');
  const state = c.linkStatus === 'approved' ? '' : c.linkStatus === 'rejected' ? ' (link not used)' : c.linkStatus === 'pending' ? ' (link waiting for approval)' : '';
  return `Credit as ${c.name}${links ? ` · ${links}${state}` : ''}`;
}

/** The upload_links columns that hold a credit (db/migrations/007_photo_credits.sql). */
export const CREDIT_COLUMNS = 'credit_choice, credit_name, credit_url, credit_instagram, credit_link_status';

/** A credit from an upload_links row. `name` falls back to the name staff gave the link. */
export function creditFromRow(row: Record<string, unknown>): PhotoCredit {
  const str = (v: unknown) => (v == null || v === '' ? null : String(v));
  const choice = str(row.credit_choice);
  const status = str(row.credit_link_status);
  return {
    choice: choice === 'credit' || choice === 'none' ? choice : null,
    name: str(row.credit_name) ?? str(row.name) ?? '',
    url: str(row.credit_url),
    instagram: str(row.credit_instagram),
    linkStatus: status === 'pending' || status === 'approved' || status === 'rejected' ? status : null,
  };
}
