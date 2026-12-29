/**
 * File names for designed social cards.
 *
 *   {YYYY-MM-DD}_{day}_{slug}[_{platform}]_{ratio}[_s{n}]_v{nn}[_UNVERIFIED].png
 *
 * Exports go in one folder per post: export/{YYYY-MM-DD}_{day}_{slug}/ (see postFolder).
 *
 * Spec: docs/social-image-system-code-handoff.md §3. Pure functions, so the
 * renderer refuses a bad name before it writes a file, and the rules are
 * pinned by test/card-naming.test.ts.
 */

export type CardPlatform = 'fb' | 'ig' | 'li';
export type CardRatio = '4x5' | '1x1' | '16x9' | '191x100';
export type CardDay = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export const CARD_PLATFORMS: readonly CardPlatform[] = ['fb', 'ig', 'li'];

export const RATIO_SIZE: Record<CardRatio, { width: number; height: number }> = {
  '4x5': { width: 1080, height: 1350 },
  '1x1': { width: 1080, height: 1080 },
  '16x9': { width: 1920, height: 1080 },
  // LinkedIn's own guideline for a landscape post image: 1.91:1.
  '191x100': { width: 1200, height: 627 },
};

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Parse YYYY-MM-DD as a calendar date (UTC, so no timezone can shift it). */
export function parsePostDate(postDate: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(postDate)) throw new Error(`Post date "${postDate}" is not YYYY-MM-DD.`);
  const d = new Date(`${postDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== postDate) {
    throw new Error(`Post date "${postDate}" is not a real date.`);
  }
  return d;
}

/** Three-letter day code. Sunday is refused: JC never posts on Sundays. */
export function dayCode(postDate: string): CardDay {
  const day = DAYS[parsePostDate(postDate).getUTCDay()] ?? 'sun';
  if (day === 'sun') throw new Error(`${postDate} is a Sunday. JC does not post on Sundays.`);
  return day;
}

/** The month folder a card lives in, e.g. "2027/01-jan". */
export function monthFolder(postDate: string): string {
  const d = parsePostDate(postDate);
  const m = d.getUTCMonth();
  return `${d.getUTCFullYear()}/${String(m + 1).padStart(2, '0')}-${MONTHS[m]}`;
}

/**
 * 2–4 lowercase words, kebab-case, describing the topic. Whether a word is a
 * person's name cannot be decided by code; that stays a human check.
 */
export function checkSlug(slug: string): string | null {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return `Slug "${slug}" must be lowercase kebab-case (a-z, 0-9, hyphens).`;
  const words = slug.split('-').length;
  if (words < 2 || words > 4) return `Slug "${slug}" has ${words} word(s); use 2–4.`;
  return null;
}

/** Source JSON base name: `2027-01-06_wed_guests-served`. */
export function sourceBaseName(postDate: string, slug: string): string {
  const err = checkSlug(slug);
  if (err) throw new Error(err);
  return `${postDate}_${dayCode(postDate)}_${slug}`;
}

export interface CardName {
  postDate: string;
  slug: string;
  /** Omit when one file serves every platform. */
  platform?: CardPlatform;
  ratio: CardRatio;
  /** Carousel slide number, 1-based. Slides are Instagram-only, so they always carry `ig`. */
  slide?: number;
  version: number;
  unverified: boolean;
}

/** The name without version or status: the identity a re-render replaces. */
export function cardStem(n: Omit<CardName, 'version' | 'unverified'>): string {
  if (n.slide !== undefined) {
    if (!Number.isInteger(n.slide) || n.slide < 1) throw new Error(`Slide number ${n.slide} must be a whole number from 1.`);
    if (n.platform !== 'ig') throw new Error('Carousel slides are Instagram-only and must carry the ig tag.');
  }
  return [
    sourceBaseName(n.postDate, n.slug),
    n.platform,
    n.ratio,
    n.slide !== undefined ? `s${n.slide}` : undefined,
  ].filter(Boolean).join('_');
}

export function cardFileName(n: CardName): string {
  if (!Number.isInteger(n.version) || n.version < 1 || n.version > 99) {
    throw new Error(`Version ${n.version} must be 1–99 (two digits).`);
  }
  return `${cardStem(n)}_v${String(n.version).padStart(2, '0')}${n.unverified ? '_UNVERIFIED' : ''}.png`;
}

const NAME_RE = /^(\d{4}-\d{2}-\d{2})_(mon|tue|wed|thu|fri|sat)_([a-z0-9-]+?)(?:_(fb|ig|li))?_(4x5|1x1|16x9|191x100)(?:_s(\d+))?_v(\d{2})(_UNVERIFIED)?\.png$/;

/** Parse a card file name; null for anything that does not follow the pattern. */
export function parseCardFileName(name: string): (CardName & { stem: string }) | null {
  const m = NAME_RE.exec(name);
  if (!m) return null;
  const [, postDate = '', , slug = '', platform, ratio, slide, version = '', unverified] = m;
  const n = {
    postDate, slug, ratio: ratio as CardRatio, version: Number(version), unverified: Boolean(unverified),
    ...(platform ? { platform: platform as CardPlatform } : {}),
    ...(slide ? { slide: Number(slide) } : {}),
  };
  return { ...n, stem: name.slice(0, name.lastIndexOf('_v' + version)) };
}

/** The next version for a stem, given every file name already in export/ and export/_old/. */
export function nextVersion(stem: string, existing: string[]): number {
  let max = 0;
  for (const name of existing) {
    const p = parseCardFileName(name);
    if (p && p.stem === stem) max = Math.max(max, p.version);
  }
  return max + 1;
}

/** The export folder for one post, e.g. 2027-01-16_sat_one-conversation. Same as the card file's base name. */
export function postFolder(postDate: string, slug: string): string {
  return sourceBaseName(postDate, slug);
}
