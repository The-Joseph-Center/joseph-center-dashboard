/**
 * The CSV importer reads a file we have never seen, from a platform whose
 * documentation we cannot read, and the numbers it produces end up on donor
 * letters and the 990. So what is pinned here is not "does it parse a CSV" but
 * the specific ways a giving export silently produces a wrong total:
 *
 *   - floating point turning $10.10 into $10.099999
 *   - a quoted "Grand Junction, CO" splitting one column into two
 *   - a midnight timezone slip moving a 31 December gift into the next tax year
 *   - an unreported fee being read as no fee
 *   - a refund line being counted as a gift
 *   - the same gift importing twice when the date range overlaps
 *
 * Run: node --test test/gift-import.test.ts
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseCsv, parseMoneyCents, parseGiftDate, parseFlag,
  guessMapping, missingRequired, normalizeRows, summarize, deriveId,
  type GiftField,
} from '../src/lib/giftImport.ts';

// --- CSV ------------------------------------------------------------------

test('parses quoted fields containing commas, quotes and newlines', () => {
  const csv = [
    'Donation ID,Donor Name,Address,Amount',
    '1,"Smith, Jane","123 Main St\nApt 2",100.00',
    '2,"The ""Big"" Fund",,50',
  ].join('\n');

  const rows = parseCsv(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[1], ['1', 'Smith, Jane', '123 Main St\nApt 2', '100.00']);
  assert.deepEqual(rows[2], ['2', 'The "Big" Fund', '', '50']);
});

test('handles CRLF, a byte-order mark and trailing blank lines', () => {
  const rows = parseCsv('﻿A,B\r\n1,2\r\n\r\n');
  assert.deepEqual(rows, [['A', 'B'], ['1', '2']]);
});

// --- money ----------------------------------------------------------------

test('money is exact cents, never a float', () => {
  assert.equal(parseMoneyCents('10.10'), 1010);
  assert.equal(parseMoneyCents('$1,234.56'), 123456);
  assert.equal(parseMoneyCents('50'), 5000);
  assert.equal(parseMoneyCents('0.07'), 7);
  assert.equal(parseMoneyCents('.5'), 50);
  assert.equal(parseMoneyCents('1234.5'), 123450);
});

test('a hundred gifts of $10.10 add up to exactly $1010.00', () => {
  // The whole reason parseMoneyCents does not use parseFloat.
  let total = 0;
  for (let i = 0; i < 100; i++) total += parseMoneyCents('10.10')!;
  assert.equal(total, 101000);
});

test('money: negatives, parens and non-numbers', () => {
  assert.equal(parseMoneyCents('-12.00'), -1200);
  assert.equal(parseMoneyCents('(12.00)'), -1200);
  assert.equal(parseMoneyCents(''), null);
  assert.equal(parseMoneyCents('n/a'), null);
  assert.equal(parseMoneyCents('abc'), null);
});

test('a third decimal place rounds rather than truncating', () => {
  assert.equal(parseMoneyCents('1.005'), 101);
  assert.equal(parseMoneyCents('1.004'), 100);
});

// --- dates ----------------------------------------------------------------

const denverDay = (seconds: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver', dateStyle: 'short' })
    .format(new Date(seconds * 1000));

test('date-only values land on the right day in Denver, not the next one', () => {
  // Midnight is the boundary a timezone error crosses, which is why a date-only
  // value is anchored at noon. 31 December is the case that costs a tax year.
  for (const raw of ['2026-12-31', '12/31/2026', 'Dec 31, 2026', '31 Dec 2026']) {
    const t = parseGiftDate(raw);
    assert.ok(t !== null, `${raw} should parse`);
    assert.equal(denverDay(t!), '2026-12-31', `${raw} landed on the wrong day`);
  }
});

test('a summer date uses MDT and a winter date MST', () => {
  // -6 in July, -7 in January. A hardcoded offset gets one of these wrong.
  const july = parseGiftDate('2026-07-15')!;
  const jan = parseGiftDate('2026-01-15')!;
  assert.equal(denverDay(july), '2026-07-15');
  assert.equal(denverDay(jan), '2026-01-15');
  // Noon local in each: 18:00Z in MDT, 19:00Z in MST.
  assert.equal(new Date(july * 1000).toISOString(), '2026-07-15T18:00:00.000Z');
  assert.equal(new Date(jan * 1000).toISOString(), '2026-01-15T19:00:00.000Z');
});

test('clock times are read as Denver local, and 12-hour times correctly', () => {
  const afternoon = parseGiftDate('12/1/2026 2:37 PM')!;
  assert.equal(new Date(afternoon * 1000).toISOString(), '2026-12-01T21:37:00.000Z');
  const midnight = parseGiftDate('12/1/2026 12:15 AM')!;
  assert.equal(denverDay(midnight), '2026-12-01');
});

test('an explicit zone is honoured rather than re-interpreted', () => {
  assert.equal(parseGiftDate('2026-12-01T21:37:00Z'), Math.floor(Date.parse('2026-12-01T21:37:00Z') / 1000));
});

test('unreadable dates return null rather than a plausible wrong date', () => {
  assert.equal(parseGiftDate(''), null);
  assert.equal(parseGiftDate('sometime last week'), null);
  assert.equal(parseGiftDate('2026-13-45'), null);
});

// --- flags ----------------------------------------------------------------

test('flag columns read as yes/no, frequency or status', () => {
  assert.equal(parseFlag('Yes'), true);
  assert.equal(parseFlag('Monthly'), true);
  assert.equal(parseFlag('Refunded'), true);
  assert.equal(parseFlag('No'), false);
  assert.equal(parseFlag('One-time'), false);
  assert.equal(parseFlag('Completed'), false);
  assert.equal(parseFlag(''), false);
  // The point of null: an unknown status must not be read as "not refunded".
  assert.equal(parseFlag('Pending review'), null);
});

// --- mapping --------------------------------------------------------------

test('guesses a plausible export layout', () => {
  const headers = [
    'Donation ID', 'Donation Date', 'Donor First Name', 'Donor Last Name',
    'Email Address', 'Donation Amount', 'Total Fees', 'Net Amount',
    'Billing Address 1', 'Billing City', 'Billing State', 'Billing Zip',
    'Is Recurring', 'Anonymous', 'Designation',
  ];
  const m = guessMapping(headers);
  assert.equal(headers[m.externalId!], 'Donation ID');
  assert.equal(headers[m.givenAt!], 'Donation Date');
  assert.equal(headers[m.gross!], 'Donation Amount');
  assert.equal(headers[m.fee!], 'Total Fees');
  assert.equal(headers[m.net!], 'Net Amount');
  assert.equal(headers[m.donorEmail!], 'Email Address');
  assert.equal(headers[m.zip!], 'Billing Zip');
  assert.equal(headers[m.designation!], 'Designation');
  assert.equal(missingRequired(m).length, 0);
});

test('"Fee Amount" beside "Amount" does not become the gross', () => {
  const headers = ['Date', 'Amount', 'Fee Amount'];
  const m = guessMapping(headers);
  assert.equal(headers[m.gross!], 'Amount');
  assert.equal(headers[m.fee!], 'Fee Amount');
});

test('one column is never claimed by two fields', () => {
  const m = guessMapping(['Date', 'Amount', 'Name']);
  const used = Object.values(m).filter((i) => i >= 0);
  assert.equal(new Set(used).size, used.length);
});

test('a file with no date or amount column is reported, not half-imported', () => {
  const missing = missingRequired(guessMapping(['Donor', 'Notes'])).map((f) => f.field);
  assert.deepEqual(missing.sort(), ['givenAt', 'gross']);
});

// --- normalization --------------------------------------------------------

const EXPORT = [
  'Donation ID,Donation Date,Donor Name,Email Address,Billing Address 1,Billing City,Billing State,Billing Zip,Donation Amount,Total Fees,Net Amount,Is Recurring,Status,Designation',
  'cg-1,12/1/2026,"Martin, Betsy",betsy@example.com,"12 Elm St",Grand Junction,CO,81501,"$100.00",3.20,96.80,No,Completed,General Fund',
  'cg-2,12/15/2026,Jon Dixon,jon@example.com,,,,,"$1,250.00",37.75,1212.25,Yes,Completed,Angel Tree',
  'cg-3,12/20/2026,Anonymous Friend,,,,,,25,1.05,23.95,No,Refunded,General Fund',
].join('\n');

function load(csv: string) {
  const rows = parseCsv(csv);
  const headers = rows[0]!;
  const mapping = guessMapping(headers);
  return { headers, mapping, ...normalizeRows(headers, rows.slice(1), mapping) };
}

test('a realistic export normalizes cleanly', () => {
  const { gifts, problems } = load(EXPORT);
  assert.equal(problems.length, 0);
  assert.equal(gifts.length, 3);

  const [a, b, c] = gifts;
  assert.equal(a!.externalId, 'cg-1');
  assert.equal(a!.derivedId, false);
  assert.equal(a!.grossCents, 10000);
  assert.equal(a!.feeCents, 320);
  assert.equal(a!.netCents, 9680);
  assert.equal(a!.donorName, 'Martin, Betsy');
  assert.equal(a!.city, 'Grand Junction');
  assert.equal(a!.zip, '81501');
  assert.equal(a!.recurring, false);
  assert.equal(a!.refunded, false);

  assert.equal(b!.grossCents, 125000);
  assert.equal(b!.recurring, true);
  assert.equal(b!.designation, 'Angel Tree');

  // Status=Refunded must reach the row, so totals can exclude it.
  assert.equal(c!.refunded, true);
  assert.equal(c!.donorEmail, '');
});

test('the raw row is kept under the export’s own column names', () => {
  const { gifts } = load(EXPORT);
  assert.equal(gifts[0]!.raw['Donation Amount'], '$100.00');
  assert.equal(gifts[0]!.raw['Designation'], 'General Fund');
});

test('a refund written as a negative line is skipped, not subtracted', () => {
  const csv = [
    'Donation ID,Donation Date,Donation Amount',
    'r-1,12/1/2026,-50.00',
    'r-2,12/1/2026,(25.00)',
    'g-1,12/1/2026,10.00',
  ].join('\n');
  const { gifts, problems } = load(csv);
  assert.equal(gifts.length, 1);
  assert.equal(gifts[0]!.grossCents, 1000);
  assert.equal(problems.filter((p) => p.severity === 'skip').length, 2);
  assert.ok(problems.every((p) => p.severity !== 'skip' || /refund/.test(p.message)));
});

test('a bad row costs that row only, and is named by its line number', () => {
  const csv = [
    'Donation ID,Donation Date,Donation Amount',
    'ok-1,12/1/2026,10.00',
    'bad-1,not a date,10.00',
    'bad-2,12/3/2026,not money',
    'ok-2,12/4/2026,20.00',
  ].join('\n');
  const { gifts, problems } = load(csv);
  assert.equal(gifts.length, 2);
  assert.deepEqual(problems.map((p) => p.line), [3, 4]);
});

test('the same donation id twice in one file imports once', () => {
  const csv = [
    'Donation ID,Donation Date,Donation Amount',
    'dup,12/1/2026,10.00',
    'dup,12/1/2026,10.00',
  ].join('\n');
  const { gifts, problems } = load(csv);
  assert.equal(gifts.length, 1);
  assert.match(problems[0]!.message, /already appeared on line 2/);
});

test('with no id column, ids are derived and the caller is told', () => {
  const csv = [
    'Donation Date,Donor Name,Donation Amount',
    '12/1/2026,Betsy Martin,100.00',
    '12/2/2026,Betsy Martin,100.00',
  ].join('\n');
  const { gifts, anyDerivedIds } = load(csv);
  assert.equal(anyDerivedIds, true);
  assert.equal(gifts.length, 2);
  assert.ok(gifts[0]!.derivedId);
  // Different days, so different keys — the derived id must not collapse them.
  assert.notEqual(gifts[0]!.externalId, gifts[1]!.externalId);
});

test('derived ids are stable across runs, so a re-import does not double-count', () => {
  const csv = 'Donation Date,Donor Name,Donation Amount\n12/1/2026,Betsy Martin,100.00';
  assert.equal(load(csv).gifts[0]!.externalId, load(csv).gifts[0]!.externalId);
  assert.equal(
    load(csv).gifts[0]!.externalId,
    deriveId({ givenAt: parseGiftDate('12/1/2026')!, grossCents: 10000, donorEmail: '', donorName: 'Betsy Martin', designation: '' })
  );
});

test('two genuinely identical gifts with no id cannot be told apart, and that is reported', () => {
  // A real possibility: the same donor gives $25 twice in one day. Without a
  // donation id there is no honest way to distinguish them, so the second is
  // skipped and said out loud rather than silently merged or silently doubled.
  const csv = [
    'Donation Date,Donor Name,Donation Amount',
    '12/1/2026,Betsy Martin,25.00',
    '12/1/2026,Betsy Martin,25.00',
  ].join('\n');
  const { gifts, problems } = load(csv);
  assert.equal(gifts.length, 1);
  assert.match(problems[0]!.message, /no donation id/);
});

test('an unrecognized flag warns but keeps the gift', () => {
  const csv = [
    'Donation ID,Donation Date,Donation Amount,Status',
    'x-1,12/1/2026,10.00,Pending review',
  ].join('\n');
  const { gifts, problems } = load(csv);
  assert.equal(gifts.length, 1);
  assert.equal(gifts[0]!.refunded, false);
  assert.equal(problems[0]!.severity, 'warn');
  assert.match(problems[0]!.message, /did not understand/);
});

// --- summary --------------------------------------------------------------

test('the preview totals match the file', () => {
  const { gifts } = load(EXPORT);
  const s = summarize(gifts);
  assert.equal(s.gifts, 3);
  assert.equal(s.grossCents, 10000 + 125000 + 2500);
  assert.equal(s.netCents, 9680 + 121225 + 2395);
  assert.equal(s.feeCents, 320 + 3775 + 105);
  assert.equal(s.donors, 3);
  assert.equal(s.withEmail, 2);
  assert.equal(s.withAddress, 1);
  assert.equal(s.recurring, 1);
  assert.equal(s.refunded, 1);
});

test('a net total is withheld unless every row reported one', () => {
  // Treating an unreported fee as zero is the exact mistake this table exists
  // to stop making, so the summary refuses to total a partial column.
  const csv = [
    'Donation ID,Donation Date,Donation Amount,Net Amount',
    'a,12/1/2026,10.00,9.68',
    'b,12/2/2026,10.00,',
  ].join('\n');
  const s = summarize(load(csv).gifts);
  assert.equal(s.gifts, 2);
  assert.equal(s.grossCents, 2000);
  assert.equal(s.netCents, null);
});

test('an empty file summarizes to nothing rather than throwing', () => {
  const s = summarize([]);
  assert.equal(s.gifts, 0);
  assert.equal(s.grossCents, 0);
  assert.equal(s.netCents, null);
  assert.equal(s.firstGift, null);
});

// ---------------------------------------------------------------------------
// The real Colorado Gives export
//
// Every guess below was wrong before a genuine Donations report was seen, and
// two of them were wrong quietly: 'id' matched "Hide Amount" (h-ID-e), giving
// all 204 gifts the id "No" so that 202 were dropped as duplicates of each
// other, and 'fee' matched "Transaction Fee Rate" — a percentage — in
// preference to "Transaction Fee Cost".
//
// The header row is pinned verbatim. If Colorado Gives renames a column this
// test fails, which is the point: it is the only warning we get, since their
// help centre returns 403 to every automated read.
// ---------------------------------------------------------------------------

const COLORADO_GIVES_HEADERS = [
  'Tracking #', 'Type', 'Date', 'Time (Mountain)', 'Donor First Name', 'Donor Last Name',
  'Address', 'City', 'State', 'Zip', 'Country', 'Billing Phone', 'Email', 'Designation',
  'Dedication Type', 'Dedication Name', 'Send Dedication Email', 'Dedication Email Address',
  'Dedication Email Message', 'Source', 'Page Creator', 'Donation Site', 'Team Name',
  'Giving Event Name', 'Repeats', 'Payment Method', 'Origin', 'Amount', 'Transaction Fee Rate',
  'Transaction Fee Cost', 'Fees Covered', 'Covered Cost', 'Net Cost', 'Net Amount', 'Refund',
  'Disbursement Date', 'Referral Code', 'Fully Anonymous', 'Publicly Hidden', 'Hide Amount',
  'Associated Groups', 'Fundraiser Tracking ID', 'External Transaction Tracking ID',
  'Entered At (Mountain)', 'Entered By', 'Processing Entity Name', 'EZ Tax Credit',
  'Child Care Credit', 'Homeless Tax Credit', 'Dropdown form 3 (ID14301)',
  'electronic mailing list (ID7845)', 'physical mailing list (ID7846)',
  'How did you hear about us (ID7847)', 'Tax Credit: Donor Interest (ID7898)',
  'Radio buttons form 3 (ID10142)', 'Phone Number (ID10911)', 'Advisory Institution',
  'Other Advisory Institution', 'Advisor Name', 'Advisor Email', 'Advisor Phone',
  'Advised Payment Details', 'Advised Gift Type', 'Notes',
];

test('the real Colorado Gives header row maps to the right columns', () => {
  const m = guessMapping(COLORADO_GIVES_HEADERS);
  const col = (f: GiftField) => (m[f] === undefined ? null : COLORADO_GIVES_HEADERS[m[f]!]);

  assert.strictEqual(col('externalId'), 'Tracking #');
  assert.strictEqual(col('givenAt'), 'Date');
  assert.strictEqual(col('gross'), 'Amount');
  assert.strictEqual(col('fee'), 'Transaction Fee Cost', 'the RATE is a percentage, not money');
  assert.strictEqual(col('net'), 'Net Amount');
  assert.strictEqual(col('firstName'), 'Donor First Name');
  assert.strictEqual(col('lastName'), 'Donor Last Name');
  assert.strictEqual(col('donorEmail'), 'Email');
  assert.strictEqual(col('address'), 'Address');
  assert.strictEqual(col('city'), 'City');
  assert.strictEqual(col('state'), 'State');
  assert.strictEqual(col('zip'), 'Zip');
  assert.strictEqual(col('recurring'), 'Repeats');
  assert.strictEqual(col('anonymous'), 'Fully Anonymous');
  assert.strictEqual(col('designation'), 'Designation');
});

test('no field is guessed onto somebody else\'s name column', () => {
  const m = guessMapping(COLORADO_GIVES_HEADERS);
  const claimed = Object.values(m).map((i) => COLORADO_GIVES_HEADERS[i]!);
  for (const stolen of ['Team Name', 'Giving Event Name', 'Advisor Name', 'Page Creator',
                        'Tax Credit: Donor Interest (ID7898)', 'Hide Amount',
                        'Transaction Fee Rate', 'Dedication Name']) {
    assert.ok(!claimed.includes(stolen), `${stolen} should not be mapped to any field`);
  }
});

test('a short alias still wins a header it begins', () => {
  // The coverage floor must not cost us the ordinary cases.
  const m = guessMapping(['Date', 'Fee Amount', 'Donation Amount', 'Email']);
  assert.strictEqual(m.fee, 1);
  assert.strictEqual(m.gross, 2);
});
