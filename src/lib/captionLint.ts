/**
 * Caption linter — the ten machine-checkable items from the pre-publish
 * checklist, run against a draft caption.
 *
 * This exists because both failures we know about passed a human eye: a stale
 * #GivingTuesday on a 12/17 post, and a leftover f.mtr.cool short link that was
 * nearly reused. Neither is a judgement call. Both are two lines of code.
 *
 * What it will NOT do is approve a post. The seven human checks in
 * CHECKLIST — permission, repetition, voice, backed claims, public totals,
 * last names, actually scheduled — are the ones that need a person, and a
 * green light here must never read as a green light overall. `lintCaption`
 * returns `humanChecksRemaining` for exactly that reason.
 *
 * Pure: no network, no DOM. Importable from a Vue page, a function or a test.
 */
import {
  APPROVED_LINKS, BANNED_LINK_PATTERNS, HASHTAGS, PLATFORMS, RETIRED_FACTS,
  SITE_ORIGIN, TERMINOLOGY, activeHashtags, bannedPhrases, checklistFor,
  platformRule, type ChecklistItem, type Platform,
} from './socialStandards.ts';

export type Severity =
  /** Must be fixed before posting. Wrong, retired, or against a project rule. */
  | 'error'
  /** Probably wrong, or needs a human to confirm. */
  | 'warning';

export interface Finding {
  /** Which checklist item or rule raised it. */
  rule: string;
  severity: Severity;
  message: string;
  /** What to do instead, when there is a single right answer. */
  fix?: string;
  /** Character offset into the caption, when the finding has a location. */
  at?: number;
  /** The matched text, for highlighting. */
  match?: string;
}

export interface LintResult {
  findings: Finding[];
  errors: number;
  warnings: number;
  /** Hashtags found, without the leading #. */
  hashtags: string[];
  /** URLs found. */
  urls: string[];
  /** The checks a person still has to make. Never empty. */
  humanChecksRemaining: ChecklistItem[];
}

// ─── Scanning ─────────────────────────────────────────────────────────────

/** Bare-domain URLs are the house style, so http:// is optional. */
const URL_RE = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s]*)?/gi;
const HASHTAG_RE = /#([A-Za-z0-9_]+)/g;

/** Words that look like a bare domain but are ordinary prose. */
const NOT_A_URL = /^(e\.g|i\.e|etc|vs|a\.m|p\.m|u\.s)\.?$/i;

export function findUrls(caption: string): { url: string; at: number }[] {
  const out: { url: string; at: number }[] = [];
  for (const m of caption.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?)]+$/, '');
    if (NOT_A_URL.test(url)) continue;
    // A sentence like "the Joseph Center. Donate today" should not read as a
    // domain: require a known TLD-ish tail with no space before it.
    if (!/\.[a-z]{2,}(\/|$)/i.test(url)) continue;
    out.push({ url, at: m.index ?? 0 });
  }
  return out;
}

export function findHashtags(caption: string): { tag: string; at: number }[] {
  // Group 1 always participates when the pattern matches, so the assertion is
  // about noUncheckedIndexedAccess rather than a real possibility.
  return [...caption.matchAll(HASHTAG_RE)].map((m) => ({ tag: m[1]!, at: m.index ?? 0 }));
}

/** Case-insensitive, word-boundary search. Avoids "clients" matching inside
 *  "sufficients" and the like. */
function findPhrase(haystack: string, needle: string): number {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i');
  return haystack.search(re);
}

// ─── Rules ────────────────────────────────────────────────────────────────

function checkTerminology(caption: string, out: Finding[]) {
  for (const { phrase, ruleId, use } of bannedPhrases()) {
    const at = findPhrase(caption, phrase);
    if (at < 0) continue;
    out.push({
      rule: `terminology/${ruleId}`,
      severity: 'error',
      message: `"${phrase}" is not language we use.`,
      fix: `Use: ${use}`,
      at,
      match: caption.slice(at, at + phrase.length),
    });
  }
}

function checkRetiredFacts(caption: string, out: Finding[]) {
  // Match on the distinctive number rather than the whole sentence — nobody
  // writes a caption in the words the fact is recorded in.
  const needles: { fact: string; needle: string }[] = [
    { fact: 'guests-1200', needle: '1,200' },
    { fact: 'guests-1200', needle: '1200' },
    { fact: 'gg-16-beds', needle: '16 beds' },
    { fact: 'gg-20-savings', needle: '20% savings' },
    { fact: 'gg-waiting', needle: '50 women waiting' },
    { fact: 'day-shelter-laundry', needle: 'laundry' },
    { fact: 'old-phone', needle: '985-6133' },
    { fact: 'day-shelter-hours-fallback', needle: '8:00am' },
  ];
  for (const { fact, needle } of needles) {
    const at = findPhrase(caption, needle);
    if (at < 0) continue;
    const record = RETIRED_FACTS.find((f) => f.id === fact)!;
    out.push({
      rule: `retired-facts/${fact}`,
      severity: 'error',
      message: `"${needle}" looks like a retired figure — ${record.claim}.`,
      fix: record.useInstead ? `Check the facts bank: ${record.useInstead}` : record.note,
      at,
      match: needle,
    });
  }
}

function checkLinks(caption: string, platform: Platform, out: Finding[]) {
  const rule = platformRule(platform);
  const urls = findUrls(caption);

  for (const banned of BANNED_LINK_PATTERNS) {
    const at = caption.toLowerCase().indexOf(banned.pattern.toLowerCase());
    if (at >= 0) {
      out.push({
        rule: `links/${banned.id}`,
        severity: 'error',
        message: banned.reason,
        at,
        match: caption.slice(at, at + banned.pattern.length),
      });
    }
  }

  if (rule.linkStyle === 'link-in-bio') {
    for (const { url, at } of urls) {
      out.push({
        rule: 'links/instagram-not-clickable',
        severity: 'error',
        message: `Instagram captions do not make links clickable, so "${url}" is dead text.`,
        fix: 'Say "link in bio" and set the bio link.',
        at,
        match: url,
      });
    }
    if (urls.length === 0 && !/link in bio/i.test(caption)) {
      out.push({
        rule: 'links/instagram-no-cta',
        severity: 'warning',
        message: 'No link and no "link in bio" — the post gives no way to act.',
      });
    }
  }

  const approvedPaths = APPROVED_LINKS.map((l) => `${SITE_ORIGIN}${l.path}`.toLowerCase());
  for (const { url, at } of urls) {
    const normalized = (url.startsWith('http') ? url : `https://${url}`).toLowerCase();
    const bare = (normalized.split('?')[0] ?? normalized).replace(/\/$/, '');
    if (!normalized.includes('josephcentergj.com')) continue;
    if (!approvedPaths.includes(bare)) {
      out.push({
        rule: 'links/not-approved',
        severity: 'warning',
        message: `"${url}" is not in the approved link list.`,
        fix: 'Check the link library, or add it there if it is now standard.',
        at,
        match: url,
      });
    }
  }

  // "URL on its own line, nothing after it, no trailing period."
  for (const line of caption.split('\n')) {
    const found = findUrls(line);
    if (found.length !== 1) continue;
    const trimmed = line.trim();
    const url = found[0]!.url;
    if (trimmed === url) continue;
    if (trimmed.startsWith(url) && /^[.,;:!?]+$/.test(trimmed.slice(url.length).trim())) {
      out.push({
        rule: 'links/trailing-punctuation',
        severity: 'error',
        message: `"${trimmed}" ends with punctuation, which breaks the link on some platforms.`,
        fix: `Put the URL on its own line: ${url}`,
        match: trimmed,
      });
    }
  }
}

function checkHashtags(
  caption: string,
  platform: Platform,
  on: Date,
  out: Finding[]
) {
  const rule = platformRule(platform);
  const found = findHashtags(caption);
  const { min, max } = rule.hashtags;

  if (found.length < min || found.length > max) {
    out.push({
      rule: 'hashtags/count',
      severity: found.length > max ? 'error' : 'warning',
      message: `${found.length} hashtag${found.length === 1 ? '' : 's'} — ${rule.name} wants ${
        min === max ? min : `${min}–${max}`
      }.`,
    });
  }

  const live = new Set(activeHashtags(on).map((h) => h.tag));
  for (const { tag, at } of found) {
    if (!/^[A-Z][A-Za-z0-9]*$/.test(tag)) {
      out.push({
        rule: 'hashtags/camel-case',
        severity: 'error',
        message: `#${tag} is not CamelCase.`,
        fix: `Try #${tag.replace(/[^A-Za-z0-9]/g, '').replace(/^./, (c) => c.toUpperCase())}`,
        at,
        match: `#${tag}`,
      });
      continue;
    }
    const known = HASHTAGS.find((h) => h.tag.toLowerCase() === tag.toLowerCase());
    if (known && !live.has(known.tag)) {
      out.push({
        rule: 'hashtags/expired',
        severity: 'error',
        message: `#${tag} is date-bound and expired on ${known.validUntil}.`,
        fix: 'Remove it.',
        at,
        match: `#${tag}`,
      });
    } else if (known && known.scope) {
      out.push({
        rule: 'hashtags/scope',
        severity: 'warning',
        message: `#${tag} is for ${known.scope}.`,
        at,
        match: `#${tag}`,
      });
    } else if (!known) {
      out.push({
        rule: 'hashtags/unknown',
        severity: 'warning',
        message: `#${tag} is not in the core set.`,
        fix: 'Use a core tag, or add this one once Eric settles the list.',
        at,
        match: `#${tag}`,
      });
    }
  }
}

function checkSignOff(caption: string, platform: Platform, out: Finding[]) {
  const rule = platformRule(platform);
  if (!rule.signOff) return;
  const missing = rule.signOff.filter((line) => !caption.includes(line));
  if (missing.length) {
    out.push({
      rule: 'platform/sign-off',
      severity: 'error',
      message: `${rule.name} posts need the sign-off.`,
      fix: rule.signOff.join('\n'),
    });
  }
}

function checkFirstLine(caption: string, platform: Platform, out: Finding[]) {
  if (platform !== 'instagram') return;
  const first = (caption.split('\n')[0] ?? '').trim();
  if (first.length > 125) {
    out.push({
      rule: 'platform/first-line',
      severity: 'warning',
      message: `The first line is ${first.length} characters. Instagram truncates around 125, so it must stand alone.`,
    });
  }
}

// ─── Entry point ──────────────────────────────────────────────────────────

export function lintCaption(
  caption: string,
  platform: Platform,
  opts: { on?: Date } = {}
): LintResult {
  const on = opts.on ?? new Date();
  const findings: Finding[] = [];

  checkTerminology(caption, findings);
  checkRetiredFacts(caption, findings);
  checkLinks(caption, platform, findings);
  checkHashtags(caption, platform, on, findings);
  checkSignOff(caption, platform, findings);
  checkFirstLine(caption, platform, findings);

  findings.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'error' ? -1 : 1;
    return (a.at ?? 1e9) - (b.at ?? 1e9);
  });

  return {
    findings,
    errors: findings.filter((f) => f.severity === 'error').length,
    warnings: findings.filter((f) => f.severity === 'warning').length,
    hashtags: findHashtags(caption).map((h) => h.tag),
    urls: findUrls(caption).map((u) => u.url),
    // Always returned, never conditional. A clean lint is not an approval.
    humanChecksRemaining: checklistFor('human'),
  };
}

/**
 * The wording checks alone — banned phrases and retired figures — for text
 * that is not a caption, such as the words on a designed social card. Links,
 * hashtags and sign-offs do not apply to an image.
 */
export function lintCopy(text: string): Finding[] {
  const findings: Finding[] = [];
  checkTerminology(text, findings);
  checkRetiredFacts(text, findings);
  return findings;
}

/** Every platform at once, for a caption being cross-posted. */
export function lintAll(
  caption: string,
  opts: { on?: Date } = {}
): Record<Platform, LintResult> {
  return Object.fromEntries(
    PLATFORMS.map((p) => [p.id, lintCaption(caption, p.id, opts)])
  ) as Record<Platform, LintResult>;
}

/** True only when nothing mechanical is wrong. Deliberately not called
 *  `isApproved` — see the note at the top of this file. */
export function passesMachineChecks(result: LintResult): boolean {
  return result.errors === 0;
}

export { TERMINOLOGY, APPROVED_LINKS };
