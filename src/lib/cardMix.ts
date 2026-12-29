/**
 * The image-mix report: are at least half of each platform's posts real people?
 *
 * Rules (docs/social-image-system-code-handoff.md §7, decided 2026-12-29):
 * - A week runs Monday–Saturday. A month selects every week that ENDS in it.
 * - One row per week per platform, showing the rolling 4 weeks ending that
 *   week. Under 50% is flagged.
 * - A carousel is one post, counted by slide 1 (whoever entered the row has
 *   already applied that).
 * - A regular slot (Mon, Tue, Wed, Sat) with no row is reported as missing and
 *   left out of the percentage. A forgotten row must not look like a breach,
 *   or hide one.
 * - Thursday float posts count. Fridays are YouTube only, and Sundays are not
 *   posting days, so FB/IG/LI rows on either are reported as mistakes.
 * - More than one designed card in a week on a platform is listed.
 *
 * Pure: takes the CSV text, returns the report. Tests in test/card-mix.test.ts.
 */
import { CARD_PLATFORMS, type CardPlatform } from './cardNaming.ts';
import { WEEKLY_RHYTHM } from './socialStandards.ts';
import type { MixRow } from './cardSpec.ts';

export const MIX_COLUMNS = ['post_date', 'day', 'platform', 'content_type', 'people_in_frame', 'source', 'notes'] as const;

const DAY_MS = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);

/** Regular posting slots, from the weekly rhythm (Mon, Tue, Wed, Sat), as JS weekday numbers. */
export const REGULAR_SLOTS: number[] = WEEKLY_RHYTHM.map((s) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(s.day));

// ─── CSV ─────────────────────────────────────────────────────────────────

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function parseMixCsv(text: string): MixRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const head = splitCsvLine(lines[0] ?? '').map((h) => h.trim());
  const missing = MIX_COLUMNS.filter((c) => !head.includes(c));
  if (missing.length) throw new Error(`image-mix.csv is missing column(s): ${missing.join(', ')}.`);
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    return Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? '').trim()])) as unknown as MixRow;
  });
}

export function formatMixCsv(rows: MixRow[]): string {
  const sorted = [...rows].sort((a, b) => a.post_date.localeCompare(b.post_date) || CARD_PLATFORMS.indexOf(a.platform) - CARD_PLATFORMS.indexOf(b.platform));
  return [MIX_COLUMNS.join(','), ...sorted.map((r) => MIX_COLUMNS.map((c) => csvCell(String(r[c] ?? ''))).join(','))].join('\n') + '\n';
}

/**
 * Put a designed card's rows into the sheet, replacing its earlier rows rather
 * than appending, so a re-render (v01 → v02) never counts a post twice.
 * Replaced: rows for the same post_date and platform written by a designed
 * card. A hand-entered photo or reel row on the same day is kept, and returned
 * as a warning, because two posts in one slot is worth a look.
 */
export function upsertCardRows(existing: MixRow[], incoming: MixRow[]): { rows: MixRow[]; warnings: string[] } {
  const warnings: string[] = [];
  const key = (r: MixRow) => `${r.post_date}|${r.platform}`;
  const replacing = new Set(incoming.map(key));
  const kept = existing.filter((r) => !(replacing.has(key(r)) && r.source === 'designed'));
  for (const r of kept) {
    if (replacing.has(key(r))) warnings.push(`${r.post_date} ${r.platform}: there is also a ${r.content_type} row (${r.source}) that day. Two posts in one slot?`);
  }
  return { rows: [...kept, ...incoming], warnings };
}

// ─── Report ──────────────────────────────────────────────────────────────

export interface WeekReport {
  /** Monday and Saturday of the week. */
  weekStart: string;
  weekEnd: string;
  platform: CardPlatform;
  /** Rolling 4 weeks ending this week. */
  windowStart: string;
  posts: number;
  withPeople: number;
  /** null when there are no posts to divide by. */
  percent: number | null;
  under50: boolean;
  /** Regular slots in THIS week with no row for this platform. */
  missing: string[];
  /** Designed cards in this week on this platform. */
  designedCards: number;
}

export interface MixReport {
  month: string;
  weeks: WeekReport[];
  /** Rows on a Friday or Sunday, or otherwise unusable. */
  problems: string[];
  /** True when a week is under 50%, a slot is missing, or a row is unusable: the CLI exits non-zero. */
  failed: boolean;
}

/** Saturdays in a month: each one ends a week that belongs to it. */
export function weekEndsIn(month: string): Date[] {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new Error(`Month "${month}" must be YYYY-MM.`);
  const first = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
  const out: Date[] = [];
  for (let d = addDays(first, (6 - first.getUTCDay() + 7) % 7); d.getUTCMonth() === first.getUTCMonth(); d = addDays(d, 7)) out.push(d);
  return out;
}

export function mixReport(rows: MixRow[], month: string): MixReport {
  const problems: string[] = [];
  const usable: MixRow[] = [];
  for (const r of rows) {
    const d = new Date(`${r.post_date}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) { problems.push(`Row with post_date "${r.post_date}" is not a date.`); continue; }
    if (!CARD_PLATFORMS.includes(r.platform)) { problems.push(`${r.post_date}: platform "${r.platform}" is not fb, ig or li.`); continue; }
    const wd = d.getUTCDay();
    if (wd === 5) { problems.push(`${r.post_date} ${r.platform}: a Friday row. Fridays are YouTube only and do not count.`); continue; }
    if (wd === 0) { problems.push(`${r.post_date} ${r.platform}: a Sunday row. JC does not post on Sundays.`); continue; }
    if (r.people_in_frame !== 'yes' && r.people_in_frame !== 'no') { problems.push(`${r.post_date} ${r.platform}: people_in_frame must be yes or no.`); continue; }
    usable.push(r);
  }

  const weeks: WeekReport[] = [];
  for (const sat of weekEndsIn(month)) {
    const mon = addDays(sat, -5);
    const windowStart = addDays(mon, -21); // the Monday of the week three weeks back
    for (const platform of CARD_PLATFORMS) {
      const mine = usable.filter((r) => r.platform === platform);
      const inWindow = mine.filter((r) => r.post_date >= iso(windowStart) && r.post_date <= iso(sat));
      const inWeek = mine.filter((r) => r.post_date >= iso(mon) && r.post_date <= iso(sat));
      const posts = inWindow.length;
      const withPeople = inWindow.filter((r) => r.people_in_frame === 'yes').length;
      const percent = posts ? Math.round((withPeople / posts) * 100) : null;
      const missing: string[] = [];
      for (let d = mon; d <= sat; d = addDays(d, 1)) {
        if (REGULAR_SLOTS.includes(d.getUTCDay()) && !inWeek.some((r) => r.post_date === iso(d))) missing.push(iso(d));
      }
      weeks.push({
        weekStart: iso(mon), weekEnd: iso(sat), platform, windowStart: iso(windowStart),
        posts, withPeople, percent,
        under50: percent !== null && percent < 50,
        missing,
        designedCards: inWeek.filter((r) => r.source === 'designed').length,
      });
    }
  }
  // More than one designed card is listed, not failed: it is a rule of thumb, and the
  // percentage is what the rule actually protects.
  const failed = problems.length > 0 || weeks.some((w) => w.under50 || w.missing.length > 0);
  return { month, weeks, problems, failed };
}
