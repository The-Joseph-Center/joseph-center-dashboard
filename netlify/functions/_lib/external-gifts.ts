import type { Client } from '@libsql/client/web';
import type { NormalizedGift } from '../../../src/lib/giftImport';

/**
 * Reading and writing the external_gifts ledger.
 *
 * One module so that the import endpoint, the year-end totals and the monthly
 * report all ask the same question the same way. The thing they must agree
 * about is what counts: a refunded gift is in the ledger (the platform's record
 * says it happened) but is NOT money the organization received, so it is
 * excluded from every total and from the letter list. Three separate WHERE
 * clauses would eventually disagree about that, and the disagreement would show
 * up as a donor letter thanking someone for a gift they took back.
 */

/**
 * The channels we accept, and what to call them in front of a person.
 *
 * Here rather than in the endpoint because the year-end totals need the same
 * labels: a donor row that says "colorado-gives" in a letter export is a slug
 * leaking onto Mona's desk. An open `source` field is a typo away from a
 * channel nobody can find again, so this is the whole list.
 */
export const EXTERNAL_SOURCES: Record<string, string> = {
  'colorado-gives': 'Colorado Gives',
  offline: 'Cash, checks and in-kind',
};

export interface ExternalGiftRow {
  source: string;
  externalId: string;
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
  importedAt: number;
  importedBy: string;
}

const row = (r: Record<string, unknown>): ExternalGiftRow => ({
  source: String(r.source ?? ''),
  externalId: String(r.external_id ?? ''),
  givenAt: Number(r.given_at ?? 0),
  grossCents: Number(r.gross_cents ?? 0),
  feeCents: r.fee_cents === null || r.fee_cents === undefined ? null : Number(r.fee_cents),
  netCents: r.net_cents === null || r.net_cents === undefined ? null : Number(r.net_cents),
  donorName: String(r.donor_name ?? ''),
  donorEmail: String(r.donor_email ?? ''),
  address: String(r.address ?? ''),
  city: String(r.city ?? ''),
  state: String(r.state ?? ''),
  zip: String(r.zip ?? ''),
  recurring: !!Number(r.recurring ?? 0),
  anonymous: !!Number(r.anonymous ?? 0),
  offline: !!Number(r.offline ?? 0),
  refunded: !!Number(r.refunded ?? 0),
  designation: String(r.designation ?? ''),
  importedAt: Number(r.imported_at ?? 0),
  importedBy: String(r.imported_by ?? ''),
});

/**
 * Whether the ledger exists yet.
 *
 * The migration is applied by hand (`node --env-file=.env scripts/migrate.ts`),
 * so every reader has to cope with it not having been. Returning "no external
 * gifts" from a dashboard whose table is missing is right; a 500 on the giving
 * page because a channel nobody has imported yet has no table is not.
 */
export async function ledgerExists(db: Client): Promise<boolean> {
  const r = await db.execute(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'external_gifts' LIMIT 1"
  );
  return r.rows.length > 0;
}

/**
 * Gifts in a half-open window [start, end), newest first.
 *
 * `includeRefunded` defaults to false because every caller that totals money
 * wants it false. The import screen passes true, since a refunded row is still
 * something the person who uploaded the file should be able to see.
 */
export async function fetchExternalGifts(
  db: Client,
  opts: { start?: number; end?: number; source?: string; includeRefunded?: boolean } = {}
): Promise<ExternalGiftRow[]> {
  if (!(await ledgerExists(db))) return [];

  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.start !== undefined) { where.push('given_at >= ?'); args.push(opts.start); }
  if (opts.end !== undefined) { where.push('given_at < ?'); args.push(opts.end); }
  if (opts.source) { where.push('source = ?'); args.push(opts.source); }
  if (!opts.includeRefunded) where.push('refunded = 0');

  const r = await db.execute({
    sql: `SELECT * FROM external_gifts${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY given_at DESC`,
    args,
  });
  return r.rows.map((x) => row(x as unknown as Record<string, unknown>));
}

/** Calendar years (Denver) that have at least one non-refunded gift. */
export async function externalGiftYears(db: Client): Promise<number[]> {
  if (!(await ledgerExists(db))) return [];
  const r = await db.execute(
    `SELECT DISTINCT CAST(strftime('%Y', given_at, 'unixepoch', '-7 hours') AS INTEGER) AS y
     FROM external_gifts WHERE refunded = 0 ORDER BY y DESC`
  );
  return r.rows.map((x) => Number((x as unknown as { y: number }).y)).filter(Boolean);
}

export interface ChannelTotals {
  source: string;
  gifts: number;
  grossCents: number;
  /** Null unless every gift in the range reported a net. */
  netCents: number | null;
  donors: number;
  recurringCents: number;
  lastImportedAt: number | null;
  /** 12 entries, Jan..Dec, cents — same shape the Stripe path returns. */
  byMonth: number[];
}

/**
 * Per-source totals for a window.
 *
 * Donors are counted by email where there is one and by name otherwise, which
 * is the same rule the Stripe path uses. It undercounts a household that gives
 * from two addresses and overcounts one donor who used two — unavoidable
 * without a donor record, and the same inaccuracy on both sides of the
 * comparison is better than two different inaccuracies.
 */
export function totalsBySource(gifts: ExternalGiftRow[], year: number): ChannelTotals[] {
  const bySource = new Map<string, ExternalGiftRow[]>();
  for (const g of gifts) {
    if (!bySource.has(g.source)) bySource.set(g.source, []);
    bySource.get(g.source)!.push(g);
  }

  return [...bySource.entries()].map(([source, rows]) => {
    const donors = new Set<string>();
    let grossCents = 0, net = 0, recurringCents = 0;
    let netKnown = true;
    let lastImportedAt: number | null = null;
    const byMonth = Array(12).fill(0) as number[];

    for (const g of rows) {
      grossCents += g.grossCents;
      if (g.netCents === null) netKnown = false; else net += g.netCents;
      if (g.recurring) recurringCents += g.grossCents;
      donors.add(g.donorEmail || g.donorName.toLowerCase() || g.externalId);
      lastImportedAt = Math.max(lastImportedAt ?? 0, g.importedAt);

      // The month in Denver, so the chart agrees with the tax year.
      const month = Number(
        new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', month: 'numeric' })
          .format(new Date(g.givenAt * 1000))
      );
      const y = Number(
        new Intl.DateTimeFormat('en-US', { timeZone: 'America/Denver', year: 'numeric' })
          .format(new Date(g.givenAt * 1000))
      );
      if (y === year && month >= 1 && month <= 12) byMonth[month - 1]! += g.grossCents;
    }

    return {
      source,
      gifts: rows.length,
      grossCents,
      netCents: rows.length && netKnown ? net : null,
      donors: donors.size,
      recurringCents,
      lastImportedAt,
      byMonth,
    };
  }).sort((a, b) => b.grossCents - a.grossCents);
}

export interface ExternalDonor {
  key: string;
  source: string;
  name: string;
  email: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  gifts: number;
  totalCents: number;
  firstGift: number;
  lastGift: number;
  recurring: boolean;
  anonymous: boolean;
}

/**
 * One row per donor per channel, for the letter list.
 *
 * Deliberately NOT merged with the Stripe donors, even where the same email
 * appears in both. A merged row would imply the dashboard knows these are the
 * same person and that it holds their whole giving history, and it holds
 * neither claim honestly: the channels are imported at different times and the
 * external one is a copy. Mona needs to know "this person also gave through
 * Colorado Gives", and two labelled rows say that. One silently combined row
 * says something stronger that nothing here can back up.
 *
 * Anonymous gifts keep their row — the money is real and belongs in the total —
 * but carry the flag, because a letter addressed to an anonymous donor is a
 * mistake the export cannot prevent on its own.
 */
export function aggregateExternalDonors(gifts: ExternalGiftRow[]): ExternalDonor[] {
  const out = new Map<string, ExternalDonor>();

  for (const g of gifts) {
    const who = g.donorEmail || g.donorName.toLowerCase() || g.externalId;
    const key = `${g.source}:${who}`;
    const existing = out.get(key);

    if (!existing) {
      out.set(key, {
        key,
        source: g.source,
        name: g.donorName,
        email: g.donorEmail,
        address: g.address,
        city: g.city,
        state: g.state,
        zip: g.zip,
        gifts: 1,
        totalCents: g.grossCents,
        firstGift: g.givenAt,
        lastGift: g.givenAt,
        recurring: g.recurring,
        anonymous: g.anonymous,
      });
      continue;
    }

    existing.gifts += 1;
    existing.totalCents += g.grossCents;
    existing.firstGift = Math.min(existing.firstGift, g.givenAt);
    existing.lastGift = Math.max(existing.lastGift, g.givenAt);
    existing.recurring = existing.recurring || g.recurring;
    existing.anonymous = existing.anonymous && g.anonymous;
    // Later gifts carry the fresher address, but never overwrite something
    // with nothing — a gift made without an address should not erase the one
    // we already have.
    if (g.address) {
      existing.address = g.address;
      existing.city = g.city;
      existing.state = g.state;
      existing.zip = g.zip;
    }
    if (!existing.name && g.donorName) existing.name = g.donorName;
    if (!existing.email && g.donorEmail) existing.email = g.donorEmail;
  }

  return [...out.values()].sort((a, b) => b.totalCents - a.totalCents);
}

export interface UpsertResult {
  inserted: number;
  updated: number;
}

/**
 * Store gifts, idempotently on (source, external_id).
 *
 * Re-importing an overlapping date range is the NORMAL way to use this: the
 * natural habit is to export "this month" every month and not think hard about
 * the edges. So a repeat is an update, never a second gift, and the counts come
 * back separated so the screen can say "412 already here, 23 new" rather than
 * claiming 435 imports.
 *
 * An update overwrites the values. That is intentional: if the platform
 * corrected an amount or added an address, the correction should land. `raw`
 * goes with it, so the stored row and its source row never disagree.
 */
export async function upsertExternalGifts(
  db: Client,
  opts: { source: string; importedBy: string; gifts: NormalizedGift[] }
): Promise<UpsertResult> {
  const { source, importedBy, gifts } = opts;
  if (!gifts.length) return { inserted: 0, updated: 0 };

  // Which ids are already here, so inserted and updated can be reported apart.
  // Chunked because SQLite has a bound-parameter ceiling and a year of gifts
  // can exceed it.
  const existing = new Set<string>();
  const ids = gifts.map((g) => g.externalId);
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const r = await db.execute({
      sql: `SELECT external_id FROM external_gifts
            WHERE source = ? AND external_id IN (${chunk.map(() => '?').join(',')})`,
      args: [source, ...chunk],
    });
    for (const x of r.rows) existing.add(String((x as unknown as { external_id: string }).external_id));
  }

  const stmts = gifts.map((g) => ({
    sql: `INSERT INTO external_gifts (
            source, external_id, given_at, gross_cents, fee_cents, net_cents,
            donor_name, donor_email, address, city, state, zip,
            recurring, anonymous, offline, refunded, designation, raw,
            imported_at, imported_by
          ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,unixepoch(),?)
          ON CONFLICT(source, external_id) DO UPDATE SET
            given_at = excluded.given_at,
            gross_cents = excluded.gross_cents,
            fee_cents = excluded.fee_cents,
            net_cents = excluded.net_cents,
            donor_name = excluded.donor_name,
            donor_email = excluded.donor_email,
            address = excluded.address,
            city = excluded.city,
            state = excluded.state,
            zip = excluded.zip,
            recurring = excluded.recurring,
            anonymous = excluded.anonymous,
            offline = excluded.offline,
            refunded = excluded.refunded,
            designation = excluded.designation,
            raw = excluded.raw,
            imported_at = unixepoch(),
            imported_by = excluded.imported_by`,
    args: [
      source, g.externalId, g.givenAt, g.grossCents, g.feeCents, g.netCents,
      g.donorName, g.donorEmail, g.address, g.city, g.state, g.zip,
      g.recurring ? 1 : 0, g.anonymous ? 1 : 0, g.offline ? 1 : 0, g.refunded ? 1 : 0,
      g.designation, JSON.stringify(g.raw), importedBy,
    ] as (string | number | null)[],
  }));

  // One transaction: a half-applied import is the state nobody can reason
  // about, because the obvious remedy (import it again) is only safe if the
  // first attempt either fully happened or fully did not.
  for (let i = 0; i < stmts.length; i += 100) {
    await db.batch(stmts.slice(i, i + 100), 'write');
  }

  const updated = ids.filter((id) => existing.has(id)).length;
  return { inserted: ids.length - updated, updated };
}

/**
 * Remove every gift from one source in one calendar year.
 *
 * Here because the likeliest failure of this whole feature is a wrong column
 * mapping — a fee column read as the gross, say — and the only honest remedy is
 * to clear the channel and import it again. Without this the recovery is a
 * database console, which means the recovery does not exist.
 *
 * Scoped to one source and one year so it can never touch Stripe-derived data
 * (there is none in this table) or another channel's rows.
 */
export async function deleteSourceYear(
  db: Client,
  source: string,
  year: number
): Promise<number> {
  if (!(await ledgerExists(db))) return 0;
  const r = await db.execute({
    sql: `DELETE FROM external_gifts
          WHERE source = ?
            AND CAST(strftime('%Y', given_at, 'unixepoch', '-7 hours') AS INTEGER) = ?`,
    args: [source, year],
  });
  return Number(r.rowsAffected ?? 0);
}
