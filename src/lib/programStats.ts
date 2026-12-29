/**
 * Program numbers: the monthly stats sheet turned into one year.
 *
 * The sheet is a tab per month, each laid out Department | Category | Value,
 * with the department written once and carried down. Staff used to total a
 * year by hand with formulas. This does it for them, and does the two things
 * formulas get wrong:
 *
 * 1. Not every number can be added up. "Plates served" is a monthly count, so
 *    the year is the sum. "Currently in program" and the IFS caseload are head
 *    counts at a point in time: adding twelve of them counts the same people
 *    twelve times (IFS would read ~1,300 when it serves ~113). Those show the
 *    latest month and the range instead.
 * 2. Anything that isn't a clean number ("Over 90,000", "(not listed)", a blank)
 *    is never quietly treated as zero. It is left out of the total and listed
 *    as a note, in words someone can act on, so the sheet gets more consistent
 *    month by month.
 *
 * Pure functions: the Netlify function reads the sheet and hands the tabs here.
 */

export type StatKind = 'count' | 'snapshot';

export interface StatCell {
  raw: string;
  /** The number counted, or null when the cell is blank or not a clean number. */
  value: number | null;
  /** Why it isn't counted, or how to tidy it. */
  note?: string;
}

export interface StatRow {
  key: string;
  department: string;
  category: string;
  kind: StatKind;
  money: boolean;
  /** By month number, 1–12. A month is absent when the tab has no such row. */
  cells: Record<number, StatCell>;
  /** count rows: the sum of counted months. */
  total: number | null;
  countedMonths: number[];
  /** snapshot rows: the most recent counted month, and the range. */
  latest: { month: number; value: number } | null;
  min: number | null;
  max: number | null;
}

export interface StatNote {
  level: 'fix' | 'tidy';
  month?: number;
  rowKey?: string;
  text: string;
}

export interface YearReport {
  year: number;
  /** Months that have a tab, in order. */
  months: number[];
  /** Months before the latest one that have no tab. */
  missing: number[];
  rows: StatRow[];
  notes: StatNote[];
  ignoredTabs: { tab: string; reason: string }[];
}

export interface SheetTab { name: string; grid: string[][] }

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Spelling slips seen in the sheet, fixed before rows are matched across months. */
const TYPOS: [RegExp, string][] = [[/\bfamiles\b/g, 'families']];

/**
 * Rows that are the same thing under a different name in some months.
 * Written down rather than guessed: each one was checked against the sheet.
 */
const ALIASES: Record<string, string> = {
  // March–April call the IFS caseload "Clients for the Month"; May puts it on the department row.
  'ifs|clients for the month': 'ifs|individuals served',
  'ifs|': 'ifs|individuals served',
  // The number of meals cooked sits on the department row ("16 Meals Per Month").
  'kitchen meals per month|': 'kitchen meals per month|meals served',
  // March–October count food boxes as "Families" and snack bags as "Individuals";
  // November renamed them. The staff's 2026 year-end totals (287 and 158) are
  // exactly these rows added together, so they are the same two rows.
  'kitchen food boxes|families': 'kitchen food boxes|food boxes',
  'kitchen food boxes|individuals': 'kitchen food boxes|snack bags',
};

/** Display names for aliased rows that have no category of their own in the sheet. */
const ALIAS_LABELS: Record<string, string> = {
  'kitchen meals per month|meals served': 'Meals served',
};

/** Head counts at a point in time: never added across months. */
function kindOf(key: string): StatKind {
  const [dept = '', cat = ''] = key.split('|');
  if (/^currently\b/.test(cat) || /\bcounties served\b/.test(cat)) return 'snapshot';
  if (dept === 'ifs' && cat === 'individuals served') return 'snapshot';
  return 'count';
}

function rowKey(department: string, category: string): string {
  let d = squash(department);
  let c = squash(category);
  for (const [re, to] of TYPOS) { d = d.replace(re, to); c = c.replace(re, to); }
  const k = `${d}|${c}`;
  return ALIASES[k] ?? k;
}

const tidyLabel = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*\/\s*/g, ' / ').replace(/\bFamiles\b/g, 'Families').trim();

/**
 * One cell, read strictly. A plain number counts ("1,234", "$955.00"). A
 * number followed by words counts but gets a tidy note ("16 Meals Per Month").
 * Anything else is left out, with a note saying why.
 */
export function parseValue(raw: string): StatCell {
  const t = raw.trim();
  if (!t) return { raw, value: null };
  if (/^\(.*\)$/.test(t)) {
    return { raw, value: null, note: `Says "${t}" instead of a number. Leave it blank if it wasn't reported, or type 0 if there were none.` };
  }
  const m = t.match(/^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*([A-Za-z][A-Za-z\s]*)?$/);
  if (m) {
    const value = Number(`${m[1]!.replace(/,/g, '')}${m[2] ?? ''}`);
    if (m[3]) return { raw, value, note: `Has words after the number ("${t}"). Type just the number; the category already says what it counts.` };
    return { raw, value };
  }
  if (/^(over|about|approx\w*|around|more than|~|\+)/i.test(t)) {
    return { raw, value: null, note: `"${t}" is an estimate, so it can't be added up. Type the actual figure.` };
  }
  if (/\d,\s+\d/.test(t)) {
    return { raw, value: null, note: `"${t}" has a space after the comma. If it means ${t.replace(/,\s+/g, ',')}, remove the space.` };
  }
  if ((t.match(/\d+/g) ?? []).length > 1) {
    return { raw, value: null, note: `Two numbers in one cell ("${t}"). Give each one its own row.` };
  }
  return { raw, value: null, note: `"${t}" isn't a number, so it isn't counted.` };
}

/** The month (1–12) a tab is for, and its year if the name has one. */
export function tabMonth(name: string): { month: number; year: number | null } | null {
  const n = name.toLowerCase();
  const year = n.match(/\b(20\d\d)\b/)?.[1];
  for (let i = 0; i < 12; i++) {
    const full = MONTH_NAMES[i]!.toLowerCase();
    if (new RegExp(`\\b(${full}|${full.slice(0, 3)}t?)\\b`).test(n)) return { month: i + 1, year: year ? Number(year) : null };
  }
  return null;
}

/**
 * The year a tab without one belongs to. The sheet's tabs are just "March",
 * "April"…, so the year comes from any tab that does name one (here,
 * "Demographics for the year of 2026"), else the fallback (the current year).
 */
export function sheetYear(tabs: SheetTab[], fallback: number): number {
  const years = tabs.map((t) => t.name.match(/\b(20\d\d)\b/)?.[1]).filter(Boolean).map(Number);
  if (!years.length) return fallback;
  const counts = new Map<number, number>();
  for (const y of years) counts.set(y, (counts.get(y) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0];
}

/** Years the sheet has month tabs for, newest first. */
export function sheetYears(tabs: SheetTab[], fallback: number): number[] {
  const base = sheetYear(tabs, fallback);
  const ys = new Set<number>();
  for (const t of tabs) {
    const m = tabMonth(t.name);
    if (m) ys.add(m.year ?? base);
  }
  return [...ys].sort((a, b) => b - a);
}

interface ParsedTab { header: string; rows: { department: string; category: string; raw: string }[] }

function parseTab(grid: string[][]): ParsedTab {
  const rows: ParsedTab['rows'] = [];
  let department = '';
  let header = '';
  grid.forEach((row) => {
    const [a = '', b = '', c = ''] = row.map((x) => (x ?? '').trim());
    if (/^(department|metric)$/i.test(a)) { header = c; return; }
    if (!a && !b && !c) return;
    if (a) department = tidyLabel(a);
    rows.push({ department, category: tidyLabel(b), raw: c });
  });
  return { header, rows };
}

const sameGrid = (a: string[][], b: string[][]) => {
  const clean = (g: string[][]) => JSON.stringify(g.map((r) => r.map((c) => (c ?? '').trim())).filter((r) => r.some(Boolean)));
  return clean(a) === clean(b);
};

/** "Mar–Oct", "Jul–Sep, Nov and Dec": runs of three or more collapse to a range. */
export function monthList(ms: number[]): string {
  const short = (m: number) => MONTH_NAMES[m - 1]!.slice(0, 3);
  const parts: string[] = [];
  for (let i = 0; i < ms.length;) {
    let j = i;
    while (j + 1 < ms.length && ms[j + 1] === ms[j]! + 1) j++;
    if (j - i >= 2) parts.push(`${short(ms[i]!)}\u2013${short(ms[j]!)}`);
    else for (let k = i; k <= j; k++) parts.push(short(ms[k]!));
    i = j + 1;
  }
  return parts.length <= 2 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Build one year from the sheet's tabs. */
export function buildYear(tabs: SheetTab[], year: number, fallbackYear = year): YearReport {
  const base = sheetYear(tabs, fallbackYear);
  const notes: StatNote[] = [];
  const ignoredTabs: YearReport['ignoredTabs'] = [];

  const byMonth = new Map<number, SheetTab>();
  for (const t of tabs) {
    const m = tabMonth(t.name);
    if (!m) continue;
    if ((m.year ?? base) !== year) continue;
    if (byMonth.has(m.month)) {
      ignoredTabs.push({ tab: t.name, reason: `A second tab for ${MONTH_NAMES[m.month - 1]}; only "${byMonth.get(m.month)!.name}" is read.` });
      continue;
    }
    byMonth.set(m.month, t);
  }
  const months = [...byMonth.keys()].sort((a, b) => a - b);

  // Tabs that aren't a month: say what they are, especially a copy of one.
  for (const t of tabs) {
    if (tabMonth(t.name)) continue;
    const copyOf = months.find((m) => sameGrid(byMonth.get(m)!.grid, t.grid));
    ignoredTabs.push({
      tab: t.name,
      reason: copyOf
        ? `An exact copy of ${MONTH_NAMES[copyOf - 1]}, not a year total. The year totals on this page replace it.`
        : 'Not a month, so it isn\u2019t read.',
    });
  }

  const latestMonth = months[months.length - 1] ?? 0;
  const missing = Array.from({ length: latestMonth }, (_, i) => i + 1).filter((m) => !byMonth.has(m));

  // Rows, keyed across months. Order follows the latest month's layout, with
  // rows that have since disappeared kept at the end of their department.
  const rows = new Map<string, StatRow>();
  const deptOrder: string[] = [];
  const parsed = new Map<number, ParsedTab>();
  for (const m of months) parsed.set(m, parseTab(byMonth.get(m)!.grid));

  for (const m of [...months].reverse()) {
    for (const r of parsed.get(m)!.rows) {
      const key = rowKey(r.department, r.category);
      // A department row with nothing in it is just a heading.
      if (!r.category && !r.raw.trim()) continue;
      const dept = key.split('|')[0]!;
      if (!deptOrder.includes(dept)) deptOrder.push(dept);
      if (!rows.has(key)) {
        rows.set(key, {
          key, department: r.department,
          category: ALIAS_LABELS[key] ?? (r.category || 'Department total'),
          kind: kindOf(key), money: false, cells: {},
          total: null, countedMonths: [], latest: null, min: null, max: null,
        });
      }
    }
  }

  const wordy = new Map<string, { month: number; raw: string }[]>();
  // How each row is labelled in each month, to say where an alias was used.
  const spellings = new Map<string, Map<string, { label: string; months: number[] }>>();
  for (const m of months) {
    const p = parsed.get(m)!;
    const name = MONTH_NAMES[m - 1]!;
    if (p.header && (!/numerical|value|number/i.test(p.header) || /year to date|ytd/i.test(p.header))) {
      notes.push({ level: 'fix', month: m, text: `${name}'s value column is headed "${p.header}". If these are ${name}'s own numbers, rename it "Numerical values". If they are year-to-date, they can't be added to the other months.` });
    }
    for (const r of p.rows) {
      if (!r.category && !r.raw.trim()) continue;   // a heading
      const key = rowKey(r.department, r.category);
      const row = rows.get(key);
      if (!row) continue;
      if (row.cells[m]) {
        if (r.raw.trim()) notes.push({ level: 'fix', month: m, rowKey: key, text: `${row.department} › ${row.category} appears twice in ${name}; only the first is used.` });
        continue;
      }
      let spelled = squash(r.category);
      for (const [re, to] of TYPOS) spelled = spelled.replace(re, to);
      const sp = spellings.get(key) ?? spellings.set(key, new Map()).get(key)!;
      const entry = sp.get(spelled) ?? sp.set(spelled, { label: r.category, months: [] }).get(spelled)!;
      entry.months.push(m);
      const cell = parseValue(r.raw);
      if (!r.raw.trim() && r.category) cell.note = 'Blank. Fill it in, or type 0 if there were none.';
      row.cells[m] = cell;
      if (/\$/.test(r.raw) || /donation/i.test(row.category)) row.money = true;
      if (cell.note && cell.value !== null) {
        // Counted but untidy: gathered per row and said once, not once a month.
        (wordy.get(key) ?? wordy.set(key, []).get(key)!).push({ month: m, raw: r.raw.trim() });
      } else if (cell.note) {
        notes.push({ level: 'fix', month: m, rowKey: key, text: `${row.department} › ${row.category}: ${cell.note}` });
      }
    }
  }

  for (const [key, sp] of spellings) {
    if (sp.size < 2) continue;
    const row = rows.get(key)!;
    const current = squash(row.category);
    for (const [spelled, { label, months: ms }] of sp) {
      if (spelled === current) continue;
      const where = label ? `called "${label}"` : 'on the department row';
      notes.push({ level: 'tidy', rowKey: key, text: `${row.department} › ${row.category} is ${where} in ${monthList(ms)}; it's read as the same row. Use "${row.category}" every month.` });
    }
  }

  for (const [key, hits] of wordy) {
    const row = rows.get(key)!;
    notes.push({ level: 'tidy', rowKey: key, text: `${row.department} › ${row.category}: ${monthList(hits.map((h) => h.month))} have words after the number (e.g. "${hits[0]!.raw}"). Type just the number; the category already says what it counts.`.replace(/^(.*?: \S+) have/, (m0, a) => (hits.length === 1 ? `${a} has` : m0)) });
  }

  for (const row of rows.values()) {
    const counted = months.filter((m) => row.cells[m]?.value != null);
    row.countedMonths = counted;
    const vals = counted.map((m) => row.cells[m]!.value!);
    if (row.kind === 'count') {
      row.total = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100 : null;
    } else if (vals.length) {
      const last = counted[counted.length - 1]!;
      row.latest = { month: last, value: row.cells[last]!.value! };
      row.min = Math.min(...vals);
      row.max = Math.max(...vals);
    }
    const present = months.filter((m) => row.cells[m]);
    if (months.length > 1 && present.length < months.length && present.length > 0) {
      notes.push({ level: 'tidy', rowKey: row.key, text: `${row.department} › ${row.category}: numbers only for ${monthList(present)}. If it was renamed, use one name every month; if it's no longer tracked, remove the row.` });
    }
  }

  const ordered = deptOrder.flatMap((d) => [...rows.values()].filter((r) => r.key.split('|')[0] === d));
  const order = (n: StatNote) => n.month ?? 13;
  notes.sort((a, b) => order(a) - order(b) || (a.level === b.level ? 0 : a.level === 'fix' ? -1 : 1));
  return { year, months, missing, rows: ordered, notes, ignoredTabs };
}

/** The year as CSV: one row per category, a column per month, then the total. */
export function yearCsv(r: YearReport): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ['Department', 'Category', 'Kind', ...r.months.map((m) => MONTH_NAMES[m - 1]!), 'Year total', 'Latest', 'Range'];
  const lines = [head.map(esc).join(',')];
  for (const row of r.rows) {
    lines.push([
      row.department, row.category, row.kind === 'count' ? 'Monthly count' : 'Head count (not added)',
      ...r.months.map((m) => { const c = row.cells[m]; return c ? (c.value != null ? String(c.value) : c.raw) : ''; }),
      row.total != null ? String(row.total) : '',
      row.latest ? String(row.latest.value) : '',
      row.min != null ? `${row.min}–${row.max}` : '',
    ].map(esc).join(','));
  }
  return lines.join('\n') + '\n';
}
