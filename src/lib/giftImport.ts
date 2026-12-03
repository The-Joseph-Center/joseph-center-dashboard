/**
 * Turning a giving platform's CSV export into gift rows we can store.
 *
 * Why a mapping layer instead of a fixed parser: we do not know what Colorado
 * Gives' export looks like. Their platform is a white-labeled Mightycause, they
 * publish no API, and their help centre refuses automated reads (every article
 * answers 403), so the column names cannot be confirmed from here. Writing a
 * parser against guessed headers would produce a tool that fails on the real
 * file in a way nobody could diagnose.
 *
 * So the shape is: parse the file, GUESS the mapping from the headers, show the
 * guess to the person who has the file in front of them, and let them correct
 * it before anything is stored. The guess is a convenience; the human is the
 * authority. That also means this works unchanged for the next channel —
 * a Facebook fundraiser export, a bookkeeper's spreadsheet of cash and checks.
 *
 * Pure module, no DOM and no network, so the same normalization runs in the
 * upload page, in a Node test, and in any future webhook that receives rows
 * from a platform directly.
 */

/** A field we can store. The UI renders one select per entry, in this order. */
export type GiftField =
  | 'externalId' | 'givenAt' | 'gross' | 'fee' | 'net'
  | 'donorName' | 'firstName' | 'lastName' | 'donorEmail'
  | 'address' | 'city' | 'state' | 'zip'
  | 'recurring' | 'anonymous' | 'offline' | 'refunded' | 'designation';

export interface FieldSpec {
  field: GiftField;
  label: string;
  /** Without these the row cannot be stored. */
  required?: boolean;
  /** Lowercased header fragments, best match first. */
  aliases: string[];
  hint?: string;
}

/**
 * Header guesses, deliberately generous.
 *
 * A wrong guess is cheap — it is shown to a human before anything is written —
 * while a missed guess costs that human a dropdown. The list mixes Mightycause
 * wording (from their published Salesforce field mapping, which is the only
 * documentation of theirs that is readable), ordinary spreadsheet wording, and
 * the usual Stripe/PayPal export wording.
 */
export const FIELDS: FieldSpec[] = [
  {
    field: 'externalId',
    label: 'Donation ID',
    aliases: ['tracking #', 'tracking number', 'donation id', 'donation_id', 'transaction id',
              'transaction_id', 'gift id', 'payment id', 'receipt id', 'receipt number',
              'confirmation', 'reference', 'tracking', 'id'],
    hint: 'The platform’s own id for the gift. Without it, re-importing an overlapping date range can double-count.',
  },
  {
    field: 'givenAt',
    label: 'Date',
    required: true,
    aliases: ['donation date', 'date of donation', 'transaction date', 'gift date', 'date created',
              'created at', 'created', 'timestamp', 'date'],
  },
  {
    field: 'gross',
    label: 'Amount (gross)',
    required: true,
    aliases: ['gross amount', 'donation amount', 'gift amount', 'amount (gross)', 'gross',
              'total amount', 'amount'],
    hint: 'What the donor gave, before fees.',
  },
  {
    field: 'fee',
    label: 'Fees',
    // 'transaction fee cost' before 'transaction fee', because Colorado Gives
    // exports BOTH "Transaction Fee Cost" (dollars) and "Transaction Fee Rate"
    // (a percentage). Taking the rate as money is silent nonsense.
    aliases: ['transaction fee cost', 'total fees', 'processing fee', 'platform fee',
              'transaction fee', 'fees', 'fee'],
  },
  {
    field: 'net',
    label: 'Net received',
    aliases: ['net amount', 'amount received', 'net to organization', 'net to org', 'payout',
              'disbursed', 'net'],
  },
  // No bare 'name': a donations export is full of other people's names —
  // "Team Name", "Giving Event Name", "Advisor Name" — and whichever came
  // first won the donor's own column.
  { field: 'donorName', label: 'Donor name', aliases: ['donor name', 'full name', 'display name', 'donor'] },
  { field: 'firstName', label: 'Donor first name', aliases: ['donor first name', 'first name', 'firstname', 'donor first'] },
  { field: 'lastName', label: 'Donor last name', aliases: ['donor last name', 'last name', 'lastname', 'surname', 'donor last'] },
  { field: 'donorEmail', label: 'Donor email', aliases: ['donor email', 'email address', 'e-mail', 'email'] },
  {
    field: 'address',
    label: 'Street address',
    aliases: ['address line 1', 'address 1', 'address1', 'street address', 'billing address', 'street', 'address'],
  },
  { field: 'city', label: 'City', aliases: ['billing city', 'city'] },
  { field: 'state', label: 'State', aliases: ['billing state', 'state/province', 'province', 'state'] },
  { field: 'zip', label: 'ZIP', aliases: ['billing zip', 'postal code', 'postcode', 'zip code', 'zip'] },
  {
    field: 'recurring',
    label: 'Recurring?',
    aliases: ['repeats', 'is recurring', 'recurring', 'frequency', 'donation type', 'schedule',
              'gift type'],
  },
  { field: 'anonymous', label: 'Anonymous?', aliases: ['fully anonymous', 'is anonymous', 'anonymous', 'hide name'] },
  { field: 'offline', label: 'Offline?', aliases: ['is offline', 'offline donation', 'offline'] },
  { field: 'refunded', label: 'Refunded?', aliases: ['is refunded', 'refunded', 'refund', 'status'] },
  {
    field: 'designation',
    label: 'Fund or designation',
    aliases: ['designation', 'fund', 'campaign', 'program', 'project', 'event', 'dedicated to'],
  },
];

/** Column index per field. -1 or absent means "not in this file". */
export type Mapping = Partial<Record<GiftField, number>>;

export interface NormalizedGift {
  externalId: string;
  /** True when externalId was synthesized rather than read from the file. */
  derivedId: boolean;
  givenAt: number;
  grossCents: number;
  feeCents: number | null;
  netCents: number | null;
  donorName: string;
  donorEmail: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  recurring: boolean;
  anonymous: boolean;
  offline: boolean;
  refunded: boolean;
  designation: string;
  raw: Record<string, string>;
}

export interface RowProblem {
  /** 1-based line in the file as a person sees it, header counted. */
  line: number;
  message: string;
  /** 'skip' means the row was not imported; 'warn' means it was. */
  severity: 'skip' | 'warn';
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/**
 * RFC 4180 enough for a real export: quoted fields, doubled quotes inside them,
 * embedded commas and newlines, CRLF, and a leading byte-order mark.
 *
 * Hand-rolled rather than a dependency because the alternative is shipping a
 * parser to the browser to read one file a quarter, and because the failure
 * modes of the naive `split(',')` version are exactly the ones a donor address
 * triggers: "Grand Junction, CO" in one quoted cell.
 */
export function parseCsv(text: string): string[][] {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;

    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; continue; }
        quoted = false;
        continue;
      }
      field += c;
      continue;
    }

    if (c === '"') { quoted = true; continue; }
    if (c === ',') { row.push(field); field = ''; continue; }
    if (c === '\r') continue;
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    field += c;
  }

  row.push(field);
  rows.push(row);

  // Trailing newline leaves one empty row; a file saved from a spreadsheet can
  // leave several.
  while (rows.length && rows[rows.length - 1]!.every((f) => f.trim() === '')) rows.pop();
  return rows;
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Money as integer cents.
 *
 * Never via parseFloat: 0.1 + 0.2 is the reason donor totals end in 0.9999996,
 * and a year-end letter is the wrong place to find that out. The digits are cut
 * at the decimal point and reassembled as an integer.
 *
 * Accepts "$1,234.56", "1234.5", "(12.00)" and "-12.00" for negatives, and the
 * empty string for "not reported".
 */
export function parseMoneyCents(raw: string): number | null {
  let s = (raw ?? '').trim();
  if (!s) return null;

  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }

  s = s.replace(/[$£€\s,]/g, '');
  if (s.startsWith('-')) { negative = true; s = s.slice(1); }
  else if (s.startsWith('+')) s = s.slice(1);

  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return null;

  const [whole = '0', frac = ''] = s.split('.');
  let cents = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  // A third decimal place means the export is carrying more precision than
  // money has. Round rather than truncate, so 1.005 is 1.01 and not 1.00.
  if (frac.length > 2 && Number(frac[2]) >= 5) cents += 1;

  return negative ? -cents : cents;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * The America/Denver offset in seconds on a given instant, read from the
 * platform's own timezone database rather than hardcoded.
 *
 * MST is -7 and MDT is -6, and a hardcoded -7 puts a gift made at 11:30pm on a
 * summer evening into the next day. The same approach as
 * scripts/campaign-report.ts, for the same reason.
 */
function denverOffsetSeconds(probe: Date): number {
  const name = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    timeZoneName: 'longOffset',
  }).formatToParts(probe).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT-07:00';

  const m = /GMT([+-])(\d{1,2}):?(\d{2})?/.exec(name);
  if (!m) return -7 * 3600;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3] ?? '0') * 60);
}

/**
 * A gift's date as unix seconds.
 *
 * Two cases, and the distinction matters for the 990:
 *
 *   - The value carries an explicit zone ("2026-12-01T21:37:00Z"). That is an
 *     instant; use it.
 *   - The value is a local date, with or without a clock time. The platform is
 *     a Colorado one, so it is read as America/Denver. A DATE-ONLY value is
 *     anchored at NOON Denver, not midnight: midnight is the boundary a
 *     timezone error crosses, so a gift dated 31 December would land in the
 *     following tax year on any reader an hour east. Noon cannot.
 *
 * The Denver assumption is the one thing here worth confirming against a real
 * export — if the file turns out to be UTC, gifts near midnight sit on the
 * wrong day. Nothing else in this module depends on it.
 */
export function parseGiftDate(raw: string): number | null {
  const s = (raw ?? '').trim();
  if (!s) return null;

  // An explicit zone: let the platform resolve it.
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s) && /\d{4}-\d{2}-\d{2}/.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : Math.floor(t / 1000);
  }

  let y: number | undefined, mo: number | undefined, d: number | undefined;
  let hh = 12, mm = 0, ss = 0, sawTime = false;

  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?/i.exec(s);
  if (time) {
    sawTime = true;
    hh = Number(time[1]);
    mm = Number(time[2]);
    ss = Number(time[3] ?? '0');
    const ampm = time[4]?.toLowerCase().replace(/\./g, '');
    if (ampm === 'pm' && hh < 12) hh += 12;
    if (ampm === 'am' && hh === 12) hh = 0;
  }

  const datePart = time ? s.slice(0, time.index) + s.slice(time.index + time[0].length) : s;

  let m: RegExpExecArray | null;
  if ((m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(datePart))) {
    y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]);
  } else if ((m = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(datePart))) {
    // US order. Every export we expect is from a US platform, and a file in
    // D/M/Y would be wrong in a way this cannot detect — which is why the
    // preview shows parsed dates back to the person before anything is stored.
    mo = Number(m[1]); d = Number(m[2]);
    y = Number(m[3]);
    if (y < 100) y += y < 70 ? 2000 : 1900;
  } else if ((m = /([A-Za-z]{3,})\.?\s+(\d{1,2})\D+(\d{4})/.exec(datePart))) {
    mo = MONTHS[m[1]!.slice(0, 3).toLowerCase()];
    d = Number(m[2]); y = Number(m[3]);
  } else if ((m = /(\d{1,2})\s+([A-Za-z]{3,})\.?\s+(\d{4})/.exec(datePart))) {
    d = Number(m[1]);
    mo = MONTHS[m[2]!.slice(0, 3).toLowerCase()];
    y = Number(m[3]);
  }

  if (!y || !mo || !d || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (sawTime && (hh > 23 || mm > 59 || ss > 59)) return null;

  // Probe the zone at noon on the same calendar day, which is nowhere near a
  // DST transition, then convert the local wall time to an instant.
  const offset = denverOffsetSeconds(new Date(Date.UTC(y, mo - 1, d, 12)));
  return Math.floor(Date.UTC(y, mo - 1, d, hh, mm, ss) / 1000) - offset;
}

const TRUE_WORDS = new Set([
  'y', 'yes', 'true', 't', '1', 'x', 'on', 'checked',
  'recurring', 'monthly', 'weekly', 'quarterly', 'annually', 'yearly', 'subscription',
  'refunded', 'refund', 'offline', 'anonymous',
]);
const FALSE_WORDS = new Set([
  'n', 'no', 'false', 'f', '0', '', 'off', 'unchecked', '-', 'n/a', 'na', 'none',
  'one-time', 'one time', 'onetime', 'single', 'once',
  'completed', 'complete', 'succeeded', 'success', 'paid', 'settled', 'online',
]);

/**
 * A yes/no column, which in a real export is rarely a boolean.
 *
 * The same reader serves "Is Recurring" (Yes/No), "Frequency" (Monthly /
 * One-time) and "Status" (Completed / Refunded), because an export tends to
 * carry one of those rather than all three. An unrecognized word returns null
 * so the caller can warn instead of guessing — reading an unknown status as
 * "not refunded" would quietly count refunded money as received.
 */
export function parseFlag(raw: string): boolean | null {
  const v = norm(raw ?? '');
  if (TRUE_WORDS.has(v)) return true;
  if (FALSE_WORDS.has(v)) return false;
  return null;
}

// ---------------------------------------------------------------------------
// Mapping
// ---------------------------------------------------------------------------

/**
 * Best-effort column guess from the header row.
 *
 * Exact header match wins, then "header contains the alias", scored by how much
 * of the header the alias accounts for — so a file with both "Amount" and
 * "Fee Amount" does not map `gross` to the fee column. A column is claimed by
 * at most one field, first come in FIELDS order, so the required fields get
 * first refusal on an ambiguous header.
 */
/**
 * Does `haystack` contain `needle` as whole words?
 *
 * Plain `includes` is what mapped "Hide Amount" to the donation id: "h-id-e"
 * contains "id". Every row then carried the id "No", and 202 of the 204 gifts
 * in a real Colorado Gives export were discarded as duplicates of each other.
 * The human-confirm step would have caught it, but only by making someone
 * notice — a guess that is wrong this quietly is worse than no guess.
 */
function containsWord(haystack: string, needle: string): boolean {
  for (let from = 0; ; ) {
    const i = haystack.indexOf(needle, from);
    if (i < 0) return false;
    const before = i === 0 ? '' : haystack[i - 1]!;
    const after = haystack[i + needle.length] ?? '';
    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) return true;
    from = i + 1;
  }
}

export function guessMapping(headers: string[]): Mapping {
  const normalized = headers.map(norm);
  const taken = new Set<number>();
  const mapping: Mapping = {};

  // Two passes, exact before fuzzy, across ALL fields rather than field by
  // field. Field-at-a-time let an earlier field take a column by a loose match
  // that a later field matched exactly: 'donor' is a whole word in "Donor Last
  // Name", so the full-name field claimed the surname column and the surname
  // field was left unmapped. Settling every exact match first removes that
  // whole class of theft, since a column that is somebody's exact name is never
  // better used as somebody else's approximation.
  for (const exactPass of [true, false]) {
    for (const spec of FIELDS) {
      if (mapping[spec.field] !== undefined) continue;
      let best = -1;
      let bestScore = 0;

      for (let i = 0; i < normalized.length; i++) {
        if (taken.has(i)) continue;
        const h = normalized[i]!;
        if (!h) continue;

        for (let a = 0; a < spec.aliases.length; a++) {
          const alias = spec.aliases[a]!;
          let score = 0;
          if (h === alias) score = 1000;
          // A fuzzy match must either START the header, or cover a third of
          // it. Without that, a short alias lands on a long unrelated column:
          // a Colorado Gives export carries 64 columns, many of them custom
          // form questions, and 'donor' is a whole word inside "Tax Credit:
          // Donor Interest (ID7898)" — 15% of it, and not its subject.
          //
          // Coverage alone was too blunt — it rejected 'fee' against "Fee
          // Amount" at 30%. A header that opens with the alias is about that
          // thing whatever follows, which is the case coverage misjudges.
          else if (
            !exactPass && containsWord(h, alias) &&
            (h.startsWith(alias) || alias.length / h.length >= 0.34)
          ) {
            score = 100 + Math.round((alias.length / h.length) * 50);
          } else continue;

          // Earlier aliases are the more specific ones.
          score -= a;
          if (score > bestScore) { bestScore = score; best = i; }
          break;
        }
      }

      if (best >= 0) { mapping[spec.field] = best; taken.add(best); }
    }
  }

  return mapping;
}

/** Fields that must be mapped before an import can run. */
export function missingRequired(mapping: Mapping): FieldSpec[] {
  return FIELDS.filter((f) => f.required && !(mapping[f.field]! >= 0));
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

const cell = (row: string[], mapping: Mapping, field: GiftField): string => {
  const i = mapping[field];
  if (i === undefined || i < 0) return '';
  return (row[i] ?? '').trim();
};

/**
 * A stable id for an export with no id column of its own.
 *
 * Deterministic and readable rather than hashed, so a duplicate is diagnosable
 * by reading it. It is a WEAKER key than the platform's: if the platform later
 * corrects the amount or spelling, the corrected row has a different derived id
 * and imports as a second gift. The importer surfaces that rather than hiding
 * it, and the fix is to map a real id column if the export has one.
 */
export function deriveId(g: {
  givenAt: number; grossCents: number; donorEmail: string; donorName: string; designation: string;
}): string {
  const who = (g.donorEmail || g.donorName || 'unknown').toLowerCase();
  const day = new Date(g.givenAt * 1000).toISOString().slice(0, 10);
  return `derived:${day}|${g.grossCents}|${who}|${norm(g.designation)}`;
}

export interface NormalizeResult {
  gifts: NormalizedGift[];
  problems: RowProblem[];
  /** True when any id had to be derived — the UI warns about re-imports. */
  anyDerivedIds: boolean;
}

/**
 * Turn the data rows into gifts, collecting every reason a row was dropped.
 *
 * Nothing throws. A single malformed row in a 400-row export should cost that
 * row, named by line number, not the whole import — the person uploading cannot
 * fix a file they cannot get a report on.
 */
export function normalizeRows(headers: string[], rows: string[][], mapping: Mapping): NormalizeResult {
  const gifts: NormalizedGift[] = [];
  const problems: RowProblem[] = [];
  const seen = new Map<string, number>();
  let anyDerivedIds = false;

  rows.forEach((row, idx) => {
    const line = idx + 2; // header is line 1
    if (row.every((f) => f.trim() === '')) return;

    const givenAt = parseGiftDate(cell(row, mapping, 'givenAt'));
    if (givenAt === null) {
      problems.push({ line, severity: 'skip', message: `could not read the date "${cell(row, mapping, 'givenAt')}"` });
      return;
    }

    const grossCents = parseMoneyCents(cell(row, mapping, 'gross'));
    if (grossCents === null) {
      problems.push({ line, severity: 'skip', message: `could not read the amount "${cell(row, mapping, 'gross')}"` });
      return;
    }
    if (grossCents === 0) {
      problems.push({ line, severity: 'skip', message: 'amount is zero' });
      return;
    }
    if (grossCents < 0) {
      // A negative row in a giving export is a refund or a chargeback written
      // as its own line. Importing it as a gift would subtract from the total
      // in a way no donor letter should ever reflect.
      problems.push({ line, severity: 'skip', message: `negative amount (${grossCents} cents) — looks like a refund line, not a gift` });
      return;
    }

    const first = cell(row, mapping, 'firstName');
    const last = cell(row, mapping, 'lastName');
    const donorName = cell(row, mapping, 'donorName') || [first, last].filter(Boolean).join(' ');

    const flag = (field: GiftField): boolean => {
      const i = mapping[field];
      if (i === undefined || i < 0) return false;
      const v = parseFlag(row[i] ?? '');
      if (v === null) {
        problems.push({
          line, severity: 'warn',
          message: `did not understand ${field} = "${(row[i] ?? '').trim()}" — treated as no`,
        });
        return false;
      }
      return v;
    };

    const raw: Record<string, string> = {};
    headers.forEach((h, i) => { if (h.trim()) raw[h.trim()] = (row[i] ?? '').trim(); });

    const gift: NormalizedGift = {
      externalId: cell(row, mapping, 'externalId'),
      derivedId: false,
      givenAt,
      grossCents,
      feeCents: parseMoneyCents(cell(row, mapping, 'fee')),
      netCents: parseMoneyCents(cell(row, mapping, 'net')),
      donorName,
      donorEmail: cell(row, mapping, 'donorEmail').toLowerCase(),
      address: cell(row, mapping, 'address'),
      city: cell(row, mapping, 'city'),
      state: cell(row, mapping, 'state'),
      zip: cell(row, mapping, 'zip'),
      recurring: flag('recurring'),
      anonymous: flag('anonymous'),
      offline: flag('offline'),
      refunded: flag('refunded'),
      designation: cell(row, mapping, 'designation'),
      raw,
    };

    if (!gift.externalId) {
      gift.externalId = deriveId(gift);
      gift.derivedId = true;
      anyDerivedIds = true;
    }

    const earlier = seen.get(gift.externalId);
    if (earlier !== undefined) {
      problems.push({
        line, severity: 'skip',
        message: gift.derivedId
          ? `identical to line ${earlier} (same date, amount, donor and fund) and the file has no donation id to tell them apart`
          : `donation id "${gift.externalId}" already appeared on line ${earlier}`,
      });
      return;
    }
    seen.set(gift.externalId, line);
    gifts.push(gift);
  });

  return { gifts, problems, anyDerivedIds };
}

export interface ImportSummary {
  gifts: number;
  grossCents: number;
  netCents: number | null;
  feeCents: number | null;
  donors: number;
  withEmail: number;
  withAddress: number;
  recurring: number;
  refunded: number;
  anonymous: number;
  firstGift: number | null;
  lastGift: number | null;
}

/**
 * What the preview shows before anyone presses Import.
 *
 * `netCents` is null unless EVERY row reported a net, because a total that
 * silently treats unreported fees as zero is the specific mistake this whole
 * table exists to stop making.
 */
export function summarize(gifts: NormalizedGift[]): ImportSummary {
  const donors = new Set<string>();
  let grossCents = 0, net = 0, fee = 0;
  let netKnown = true, feeKnown = true;
  let withEmail = 0, withAddress = 0, recurring = 0, refunded = 0, anonymous = 0;
  let firstGift: number | null = null, lastGift: number | null = null;

  for (const g of gifts) {
    grossCents += g.grossCents;
    if (g.netCents === null) netKnown = false; else net += g.netCents;
    if (g.feeCents === null) feeKnown = false; else fee += g.feeCents;
    donors.add(g.donorEmail || g.donorName.toLowerCase() || g.externalId);
    if (g.donorEmail) withEmail++;
    if (g.address) withAddress++;
    if (g.recurring) recurring++;
    if (g.refunded) refunded++;
    if (g.anonymous) anonymous++;
    firstGift = firstGift === null ? g.givenAt : Math.min(firstGift, g.givenAt);
    lastGift = lastGift === null ? g.givenAt : Math.max(lastGift, g.givenAt);
  }

  return {
    gifts: gifts.length,
    grossCents,
    netCents: gifts.length && netKnown ? net : null,
    feeCents: gifts.length && feeKnown ? fee : null,
    donors: donors.size,
    withEmail, withAddress, recurring, refunded, anonymous,
    firstGift, lastGift,
  };
}
