import { requireCapability, denial } from './_lib/verify-okta';
import { sheetTabs, sheetGrids, quoteTab, googleAuthMode } from './_lib/google-sheets';
import { JSON_HEADERS } from './_lib/http';
import { buildYear, sheetYears } from '../../src/lib/programStats';

/**
 * The year's program numbers, read live from the monthly stats sheet.
 *
 * Read-only, and nothing is stored: the sheet stays the place numbers are
 * entered, and this page is always exactly what the sheet says now. All the
 * judgement (what can be added up, what counts as a clean number) lives in
 * src/lib/programStats.ts, where it is tested.
 */
export async function handler(event: {
  httpMethod: string;
  headers: Record<string, string>;
  queryStringParameters: Record<string, string> | null;
}) {
  const auth = await requireCapability(event.headers, 'programStats');
  if (!auth.ok) return denial(auth);
  if (event.httpMethod !== 'GET') return { statusCode: 405, headers: JSON_HEADERS, body: JSON.stringify({ error: 'GET only.' }) };

  const sheetId = process.env.NEWSLETTER_SHEET_ID;
  if (!googleAuthMode() || !sheetId) {
    return { statusCode: 503, headers: JSON_HEADERS, body: JSON.stringify({ error: 'The stats sheet is not connected.' }) };
  }

  try {
    const names = await sheetTabs(sheetId);
    const grids = await sheetGrids(sheetId, names.map((n) => `${quoteTab(n)}!A1:D80`));
    const tabs = names.map((name, i) => ({ name, grid: grids[i] ?? [] }));

    const now = new Date().getUTCFullYear();
    const years = sheetYears(tabs, now);
    const asked = Number(event.queryStringParameters?.year);
    const year = years.includes(asked) ? asked : (years[0] ?? now);

    return {
      statusCode: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        years,
        report: buildYear(tabs, year, now),
        sheetUrl: `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`,
        readAt: Date.now(),
      }),
    };
  } catch (err) {
    console.error('program-stats:', err);
    return { statusCode: 502, headers: JSON_HEADERS, body: JSON.stringify({ error: err instanceof Error ? err.message : 'Could not read the sheet.' }) };
  }
}
