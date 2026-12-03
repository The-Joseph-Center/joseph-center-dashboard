import { requireCapability, denial } from './_lib/verify-okta';
import { turso } from './_lib/staff-directory';
import { JSON_HEADERS } from './_lib/http';
import {
  fetchExternalGifts, externalGiftYears, totalsBySource, aggregateExternalDonors,
  upsertExternalGifts, deleteSourceYear, ledgerExists, EXTERNAL_SOURCES,
} from './_lib/external-gifts';
import type { NormalizedGift } from '../../src/lib/giftImport';

/**
 * Giving that did not come through our Stripe account.
 *
 * Colorado Gives first, because it is the one that was costing us: that account
 * has been receiving gifts continuously and no screen in this dashboard could
 * see them, so "Total received" was short by a whole channel and a donor who
 * gave only there never reached Mona's letter list.
 *
 * There is no automated feed to build instead. ColoradoGives.org is a
 * white-labeled Mightycause, Mightycause publishes no API for organizations,
 * and the Colorado Gives help centre refuses automated reads. What exists is a
 * CSV download from the organization dashboard (Reports > Donations). So the
 * import is a file upload, and this endpoint is deliberately channel-agnostic:
 * if an automated feed ever appears, it posts the same normalized rows here and
 * nothing downstream changes.
 *
 * The file is parsed and mapped IN THE BROWSER (src/lib/giftImport.ts) so the
 * person who has the export in front of them can correct the column mapping
 * before anything is stored. This endpoint therefore receives rows, not a file,
 * and re-validates them — the mapping is a human decision, but "is this a
 * number" is not.
 *
 *   GET    ?year=2026              totals, channels and donor rows
 *   POST   { source, gifts: [] }   idempotent import
 *   DELETE ?source=&year=&confirm=yes   clear one channel-year to re-import
 */

const SOURCES = EXTERNAL_SOURCES;

/** A year's window in Denver. Both boundaries are 1 January, which is always MST. */
const MST_OFFSET = 7 * 3600;
const yearWindow = (year: number) => ({
  start: Math.floor(Date.UTC(year, 0, 1) / 1000) + MST_OFFSET,
  end: Math.floor(Date.UTC(year + 1, 0, 1) / 1000) + MST_OFFSET,
});

const bad = (message: string, code = 400) => ({
  statusCode: code, headers: JSON_HEADERS, body: JSON.stringify({ error: message }),
});

/**
 * Re-check every row server-side.
 *
 * Not because staff are the threat — this endpoint needs `taxData`, which is
 * three groups — but because the client does the column mapping, and a mapping
 * mistake is the expected failure. A row that arrives with a gross of
 * "January" should be refused here rather than stored as NaN and surfaced
 * months later as a total nobody can reconcile.
 */
function validate(gifts: unknown): { gifts: NormalizedGift[] } | { error: string } {
  if (!Array.isArray(gifts)) return { error: 'gifts must be an array' };
  if (!gifts.length) return { error: 'no gifts to import' };
  if (gifts.length > 5000) return { error: `too many rows in one import (${gifts.length}); split the export by date` };

  const out: NormalizedGift[] = [];
  const int = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v));
  const str = (v: unknown) => (typeof v === 'string' ? v : '');

  for (let i = 0; i < gifts.length; i++) {
    const g = gifts[i] as Record<string, unknown>;
    const at = `row ${i + 1}`;
    if (!g || typeof g !== 'object') return { error: `${at}: not an object` };
    if (!str(g.externalId).trim()) return { error: `${at}: missing an id` };
    if (!int(g.givenAt)) return { error: `${at}: date is not a whole number of seconds` };
    // 2000-01-01 to a year out. A gift dated 1970 is a unit mix-up
    // (milliseconds read as seconds) and a gift dated 2087 is a typo.
    if (g.givenAt as number < 946684800 || (g.givenAt as number) > Math.floor(Date.now() / 1000) + 31536000) {
      return { error: `${at}: date ${new Date((g.givenAt as number) * 1000).toISOString()} is outside any plausible range` };
    }
    if (!int(g.grossCents) || (g.grossCents as number) <= 0) {
      return { error: `${at}: amount must be a positive whole number of cents` };
    }
    for (const k of ['feeCents', 'netCents'] as const) {
      if (g[k] !== null && !int(g[k])) return { error: `${at}: ${k} must be whole cents or null` };
    }

    out.push({
      externalId: str(g.externalId).trim().slice(0, 200),
      derivedId: !!g.derivedId,
      givenAt: g.givenAt as number,
      grossCents: g.grossCents as number,
      feeCents: (g.feeCents ?? null) as number | null,
      netCents: (g.netCents ?? null) as number | null,
      donorName: str(g.donorName).trim().slice(0, 200),
      donorEmail: str(g.donorEmail).trim().toLowerCase().slice(0, 200),
      address: str(g.address).trim().slice(0, 300),
      city: str(g.city).trim().slice(0, 100),
      state: str(g.state).trim().slice(0, 100),
      zip: str(g.zip).trim().slice(0, 20),
      recurring: !!g.recurring,
      anonymous: !!g.anonymous,
      offline: !!g.offline,
      refunded: !!g.refunded,
      designation: str(g.designation).trim().slice(0, 200),
      raw: (g.raw && typeof g.raw === 'object' ? g.raw : {}) as Record<string, string>,
    });
  }

  return { gifts: out };
}

export async function handler(event: {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  queryStringParameters: Record<string, string> | null;
  body: string | null;
}) {
  const auth = await requireCapability(event.headers, 'taxData');
  if (!auth.ok) return denial(auth);

  const db = turso();
  const q = event.queryStringParameters ?? {};

  try {
    if (event.httpMethod === 'GET') {
      if (!(await ledgerExists(db))) {
        // Said plainly, because the fix is one command and the alternative is
        // an empty screen that looks like "no gifts" rather than "not set up".
        return {
          statusCode: 200,
          headers: JSON_HEADERS,
          body: JSON.stringify({
            ready: false,
            note: 'The external gift ledger has not been created yet. Run `node --env-file=.env scripts/migrate.ts` in the dashboard repo.',
            sources: SOURCES, years: [], year: null, channels: [], donors: [], gifts: [],
          }),
        };
      }

      const years = await externalGiftYears(db);
      const year = Number(q.year) || years[0] || new Date().getFullYear();
      const { start, end } = yearWindow(year);

      const counted = await fetchExternalGifts(db, { start, end });
      // The import screen wants to see refunded rows too; the totals must not.
      const all = await fetchExternalGifts(db, { start, end, includeRefunded: true });

      return {
        statusCode: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify({
          ready: true,
          sources: SOURCES,
          years: years.length ? years : [year],
          year,
          channels: totalsBySource(counted, year),
          donors: aggregateExternalDonors(counted),
          gifts: all.slice(0, 500),
          giftCount: all.length,
          refundedCount: all.length - counted.length,
        }),
      };
    }

    if (event.httpMethod === 'POST') {
      let payload: { source?: unknown; gifts?: unknown };
      try {
        payload = JSON.parse(event.body ?? '{}');
      } catch {
        return bad('Could not read the request body');
      }

      const source = String(payload.source ?? '').trim().toLowerCase();
      if (!SOURCES[source]) {
        return bad(`Unknown source "${source}". Expected one of: ${Object.keys(SOURCES).join(', ')}`);
      }

      const checked = validate(payload.gifts);
      if ('error' in checked) return bad(checked.error);

      if (!(await ledgerExists(db))) {
        return bad(
          'The external_gifts table does not exist yet — run `node --env-file=.env scripts/migrate.ts` before importing.',
          503
        );
      }

      const result = await upsertExternalGifts(db, {
        source,
        importedBy: auth.email ?? '',
        gifts: checked.gifts,
      });

      console.log(
        `external-gifts: ${source} import by ${auth.email ?? 'unknown'} — ` +
          `${result.inserted} new, ${result.updated} updated`
      );

      return { statusCode: 200, headers: JSON_HEADERS, body: JSON.stringify(result) };
    }

    if (event.httpMethod === 'DELETE') {
      const source = String(q.source ?? '').trim().toLowerCase();
      const year = Number(q.year);
      if (!SOURCES[source]) return bad(`Unknown source "${source}"`);
      if (!year || year < 2000 || year > 2100) return bad('A four-digit year is required');
      // Deleting a year of giving figures should not be one mistyped URL away.
      if (q.confirm !== 'yes') return bad('Add confirm=yes to clear a channel-year');

      const removed = await deleteSourceYear(db, source, year);
      console.log(`external-gifts: ${auth.email ?? 'unknown'} cleared ${removed} ${source} gift(s) for ${year}`);
      return { statusCode: 200, headers: JSON_HEADERS, body: JSON.stringify({ removed }) };
    }

    return { statusCode: 405, headers: JSON_HEADERS, body: JSON.stringify({ error: 'Method not allowed' }) };
  } catch (err) {
    console.error('external-gifts:', err);
    return bad('Could not read or write the external gift ledger', 500);
  }
}
