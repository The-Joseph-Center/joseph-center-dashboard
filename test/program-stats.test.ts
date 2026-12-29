/**
 * Program numbers (src/lib/programStats.ts). The fixture copies the shapes
 * found in the real stats sheet: tabs named by month only, a department row
 * carried down, renamed rows, head counts, and the kinds of untidy values
 * people type.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildYear, monthList, parseValue, sheetYear, sheetYears, tabMonth, yearCsv, type SheetTab } from '../src/lib/programStats.ts';

const H = ['Department', 'Category', 'Numerical Values'];
const march: SheetTab = { name: 'March', grid: [H,
  ['Kitchen (Meals per month)', '', '16 Meals Per Month'],
  ['', 'Plates served per Month', '470'],
  ['Kitchen (Food Boxes)', '', ''],
  ['', 'Familes', '13'],
  ['Donations', '', ''],
  ['', 'Inkind Donations', '$955.00'],
  ['Family Center', '', ''],
  ['', 'Currently in Program', '11'],
  ['IFS', '', ''],
  ['', 'Clients for the Month', '110'],
] };
const april: SheetTab = { name: 'April', grid: [H,
  ['Kitchen (Meals per month)', '', ''],
  ['', 'Plates served per Month', '495'],
  ['Kitchen (Food Boxes)', '', ''],
  ['', 'Families', '18'],
  ['Donations', '', ''],
  ['', 'Inkind Donations', 'Over 90,000'],
  ['Family Center', '', ''],
  ['', 'Currently in Program', '15'],
  ['IFS', '', '112'],
] };
const may: SheetTab = { name: 'May ', grid: [['Department', 'Category', 'Year to date'],
  ['Kitchen (Meals per month)', '', ''],
  ['', 'Plates served per Month', '1,026'],
  ['Kitchen (Food Boxes)', '', ''],
  ['', 'Families', '(not listed)'],
  ['', 'Snack Bags', '23'],
  ['Donations', '', ''],
  ['', 'Inkind Donations', '27, 243'],
  ['Family Center', '', ''],
  ['', 'Currently in Program', ''],
  ['IFS', 'Individuals served', '113'],
] };
const copy: SheetTab = { name: 'Demographics for the year of 2026', grid: may.grid };
const TABS = [march, april, may, copy];

test('stats: month tabs, the sheet year, and the copy tab', () => {
  assert.deepEqual(tabMonth('May '), { month: 5, year: null });
  assert.deepEqual(tabMonth('Sept 2027'), { month: 9, year: 2027 });
  assert.equal(tabMonth('Demographics for the year of 2026'), null);
  assert.equal(sheetYear(TABS, 2030), 2026);
  assert.equal(sheetYear([march], 2030), 2030);
  assert.deepEqual(sheetYears(TABS, 2030), [2026]);
  const r = buildYear(TABS, 2026);
  assert.deepEqual(r.months, [3, 4, 5]);
  assert.deepEqual(r.missing, [1, 2]);
  assert.match(r.ignoredTabs[0]!.reason, /exact copy of May, not a year total/);
});

test('stats: values are read strictly, never guessed', () => {
  assert.equal(parseValue('$4,203.00').value, 4203);
  assert.equal(parseValue('1,026').value, 1026);
  const words = parseValue('16 Meals Per Month');
  assert.equal(words.value, 16);
  assert.match(words.note!, /just the number/);
  for (const [raw, re] of [['Over 90,000', /estimate/], ['(not listed)', /instead of a number/], ['27, 243', /space after the comma.*27,243/], ['16 Meals, 101 people served', /Two numbers/], ['lots', /isn't a number/]] as const) {
    const c = parseValue(raw);
    assert.equal(c.value, null, raw);
    assert.match(c.note!, re, raw);
  }
  assert.deepEqual(parseValue('  '), { raw: '  ', value: null });
});

test('stats: monthly counts add up; untidy cells are left out, not zeroed', () => {
  const r = buildYear(TABS, 2026);
  const row = (k: string) => r.rows.find((x) => x.key === k)!;
  assert.equal(row('kitchen meals per month|plates served per month').total, 470 + 495 + 1026);
  // "Familes" (March) and "Families" are the old name for food boxes.
  const boxes = row('kitchen food boxes|food boxes');
  assert.equal(boxes.total, 31);
  assert.deepEqual(boxes.countedMonths, [3, 4]);
  assert.equal(r.rows.find((x) => x.key === 'kitchen food boxes|families'), undefined);
  const inkind = row('donations|inkind donations');
  assert.equal(inkind.total, 955);
  assert.equal(inkind.money, true);
  assert.equal(row('kitchen meals per month|meals served').category, 'Meals served');
  assert.equal(row('kitchen meals per month|meals served').total, 16);
});

test('stats: head counts are never added; they show the latest month and the range', () => {
  const r = buildYear(TABS, 2026);
  const ifs = r.rows.find((x) => x.key === 'ifs|individuals served')!;   // three spellings across three months
  assert.equal(ifs.kind, 'snapshot');
  assert.equal(ifs.total, null);
  assert.deepEqual(ifs.latest, { month: 5, value: 113 });
  assert.deepEqual([ifs.min, ifs.max], [110, 113]);
  const current = r.rows.find((x) => x.key === 'family center|currently in program')!;
  assert.deepEqual(current.latest, { month: 4, value: 15 });   // May is blank, so April is the latest
});

test('stats: every problem becomes a note someone can act on', () => {
  const r = buildYear(TABS, 2026);
  const text = r.notes.map((n) => n.text).join('\n');
  assert.match(text, /May's value column is headed "Year to date"/);
  assert.match(text, /Inkind Donations: "Over 90,000" is an estimate/);
  assert.match(text, /Currently in Program: Blank/);
  assert.match(text, /Snack Bags: numbers only for May/);
  assert.ok(!/twice/.test(text), 'an empty IFS heading is not a second row');
  const ms = r.notes.map((n) => n.month ?? 13);
  assert.deepEqual(ms, [...ms].sort((a, b) => a - b), 'notes run in month order, year-wide ones last');
});

test('stats: month lists collapse runs', () => {
  assert.equal(monthList([3, 4, 5, 6, 7, 8, 9, 10]), 'Mar\u2013Oct');
  assert.equal(monthList([7, 8, 9, 11, 12]), 'Jul\u2013Sep, Nov and Dec');
  assert.equal(monthList([11, 12]), 'Nov and Dec');
});

test('stats: CSV has a column per month and the right total per kind', () => {
  const csv = yearCsv(buildYear(TABS, 2026)).split('\n');
  assert.equal(csv[0], 'Department,Category,Kind,March,April,May,Year total,Latest,Range');
  assert.ok(csv.includes('Kitchen (Meals per month),Plates served per Month,Monthly count,470,495,1026,1991,,'));
  assert.ok(csv.some((l) => l.startsWith('IFS,Individuals served,Head count (not added),110,112,113,,113,110\u2013113')));
});

test('stats: a row typed with words in several months gets one note, not one per month', () => {
  const r = buildYear(TABS, 2026);
  const meals = r.notes.filter((n) => n.rowKey === 'kitchen meals per month|meals served' && /words/.test(n.text));
  assert.equal(meals.length, 1);
  assert.match(meals[0]!.text, /Mar has words after the number \(e\.g\. "16 Meals Per Month"\)/);
});

test('stats: renamed rows merge, and the page says where the old name was used', () => {
  const tab = (name: string, rows: string[][]) => ({ name, grid: [H, ['Kitchen (Food Boxes)', '', ''], ...rows] });
  const r = buildYear([
    tab('October', [['', 'Families', '73'], ['', 'Individuals', '30']]),
    tab('November', [['', 'Food Boxes', '31'], ['', 'Snack Bags', '23']]),
  ], 2026);
  assert.deepEqual(r.rows.map((x) => `${x.category}=${x.total}`), ['Food Boxes=104', 'Snack Bags=53']);
  const text = r.notes.map((n) => n.text).join('\n');
  assert.match(text, /Food Boxes is called "Families" in Oct; it's read as the same row/);
  assert.match(text, /Snack Bags is called "Individuals" in Oct/);
  assert.ok(!/numbers only for/.test(text), 'a renamed row is not reported as missing months');
});
