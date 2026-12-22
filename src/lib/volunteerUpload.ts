/**
 * Volunteer photographers: their upload links, what they are asked, and what
 * their sends are called.
 *
 * ─── Why links, and why review ──────────────────────────────────────────
 * Volunteers cannot sign in, so each gets a personal link. A link is a
 * secret, and secrets leak — so the most a link can do is put files into
 * "Volunteer uploads — review first", outside the library, where Metricool's
 * picker would not normally be pointed. Nothing reaches the photo library
 * until a staff member has looked and answered the library's consent
 * questions themselves. A volunteer's answers are recorded as what they told
 * us, never as clearance.
 *
 * Pure: no Drive, no database.
 */
import { SHOT_CATEGORIES } from './photoLibrary.ts';

export const REVIEW_ROOT = 'Volunteer uploads — review first';

export const LINK_DAYS = [30, 60, 90] as const;
export const DEFAULT_LINK_DAYS = 60;
export const DEFAULT_MAX_FILES = 200;
export const MAX_FILES_PER_SEND = 100;
export const ABOUT_MAX = 1000;

/** Where the volunteer page lives. The secret goes after `#`, so it is never sent to a server or in a Referer. */
export const VOLUNTEER_PATH = '/photos';

export interface LinkFacts {
  expiresAt: number;
  revokedAt: number | null;
  maxFiles: number;
  usedFiles: number;
}

export type LinkStatus = 'active' | 'expired' | 'revoked' | 'full';

export function linkStatus(l: LinkFacts, now: number): LinkStatus {
  if (l.revokedAt) return 'revoked';
  if (now >= l.expiresAt) return 'expired';
  if (l.usedFiles >= l.maxFiles) return 'full';
  return 'active';
}

export const LINK_STATUS_TEXT: Record<Exclude<LinkStatus, 'active'>, string> = {
  revoked: 'This link has been turned off. Ask your contact at The Joseph Center for a new one.',
  expired: 'This link has expired. Ask your contact at The Joseph Center for a new one.',
  full: 'This link has reached its limit of files. Ask your contact at The Joseph Center for a new one.',
};

/** What staff must be able to say before a send is accepted — the volunteer's side of it. */
export const VOLUNTEER_RECOGNIZABLE = [
  { value: 'nobody', label: 'Nobody can be recognized' },
  { value: 'staff-ok', label: 'People can be recognized, and a staff member said it was OK' },
  { value: 'not-sure', label: "People can be recognized and I'm not sure" },
] as const;

export const VOLUNTEER_CHILDREN = [
  { value: 'none', label: 'No children' },
  { value: 'yes', label: 'Yes, there are children in some' },
] as const;

export interface VolunteerSend {
  category: string;
  takenOn: string;
  about: string;
  recognizable: string;
  children: string;
}

const realDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Checks a send's answers. The server runs this; nothing from the page is trusted. */
export function checkSend(input: unknown, today: string): { ok: true; send: VolunteerSend } | { ok: false; reason: string } {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === 'string' ? (o[k] as string).trim() : '');
  const send: VolunteerSend = {
    category: s('category'), takenOn: s('takenOn'), about: s('about').slice(0, ABOUT_MAX),
    recognizable: s('recognizable'), children: s('children'),
  };
  if (!SHOT_CATEGORIES.some((c) => c.id === send.category)) return { ok: false, reason: 'Pick what the photos are of.' };
  if (!realDate(send.takenOn)) return { ok: false, reason: 'Say when they were taken.' };
  if (send.takenOn > today) return { ok: false, reason: 'The date they were taken cannot be in the future.' };
  if (!VOLUNTEER_RECOGNIZABLE.some((x) => x.value === send.recognizable)) return { ok: false, reason: 'Say whether anyone can be recognized.' };
  if (!VOLUNTEER_CHILDREN.some((x) => x.value === send.children)) return { ok: false, reason: 'Say whether any children are in them.' };
  return { ok: true, send };
}

/** Who uploaded a file, as written on it in Drive. Distinct from any staff email. */
export const uploaderTag = (linkId: number) => `link:${linkId}`;

const tidy = (s: string, max: number) => {
  const t = s.replace(/[\\/\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max).trimEnd() : t;
};
const firstName = (name: string) => tidy(name, 40).split(' ')[0] || 'volunteer';
const categoryName = (id: string) => SHOT_CATEGORIES.find((c) => c.id === id)?.folder ?? 'Other';

/** "2026-12-20 · Day Shelter · from Sam · #7" */
export function batchFolderName(send: Pick<VolunteerSend, 'takenOn' | 'category'>, volunteer: string, batchId: number): string {
  return `${send.takenOn} · ${categoryName(send.category)} · from ${firstName(volunteer)} · #${batchId}`;
}

/** "2026-12-20 Day Shelter Sam 03.jpg" — recognizable if dragged out of its folder. */
export function batchFileName(send: Pick<VolunteerSend, 'takenOn' | 'category'>, volunteer: string, index: number, ext: string): string {
  return `${send.takenOn} ${categoryName(send.category)} ${firstName(volunteer)} ${String(index + 1).padStart(2, '0')}${ext}`;
}

// ─── The secret ───────────────────────────────────────────────────────────

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** 32 random bytes — the part of the link that grants access. */
export function newSecret(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** What is stored instead of the secret. */
export async function hashSecret(secret: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Rejects anything that is not the shape newSecret produces, before any lookup. */
export const looksLikeSecret = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s);
