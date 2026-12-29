/**
 * The image-mix report (docs/social-image-system-code-handoff.md §7): the four
 * rules Eric decided on 2026-12-29, each pinned by a case.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMixCsv, mixReport, parseMixCsv, upsertCardRows, weekEndsIn } from '../src/lib/cardMix.ts';
import type { MixRow } from '../src/lib/cardSpec.ts';

const row = (post_date: string, people: 'yes' | 'no', over: Partial<MixRow> = {}): MixRow => ({
  post_date, day: '', platform: 'ig', content_type: people === 'yes' ? 'photo' : 'card',
  people_in_frame: people, source: people === 'yes' ? 'real-photo' : 'designed', notes: '', ...over,
});

/** A full regular week for IG (Mon, Tue, Wed, Sat) with the given people pattern. */
const week = (mon: string, pattern: ('yes' | 'no')[]) => {
  const d = new Date(`${mon}T00:00:00Z`);
  return [0, 1, 2, 5].map((off, i) => row(new Date(d.getTime() + off * 86_400_000).toISOString().slice(0, 10), pattern[i]));
};

const jan = (rows: MixRow[]) => mixReport(rows, '2027-01').weeks.filter((w) => w.platform === 'ig');

test('mix: January 2027 is the weeks ending Sat 1/2 through Sat 1/30', () => {
  assert.deepEqual(weekEndsIn('2027-01').map((d) => d.toISOString().slice(0, 10)), ['2027-01-02', '2027-01-09', '2027-01-16', '2027-01-23', '2027-01-30']);
});

test('mix: the rolling window reaches back across the month boundary', () => {
  // Three December weeks all-people, then a January week all cards.
  const rows = [
    ...week('2026-12-14', ['yes', 'yes', 'yes', 'yes']),
    ...week('2026-12-21', ['yes', 'yes', 'yes', 'yes']),
    ...week('2026-12-28', ['yes', 'yes', 'yes', 'yes']),
    ...week('2027-01-04', ['no', 'no', 'no', 'no']),
  ];
  const w = jan(rows).find((x) => x.weekEnd === '2027-01-09')!;
  assert.equal(w.windowStart, '2026-12-14');
  assert.equal(w.posts, 16);
  assert.equal(w.percent, 75, 'December rows count toward the January window');
  assert.equal(w.under50, false);
});

test('mix: exactly 50% passes; one card more is flagged', () => {
  const ok = jan(week('2027-01-04', ['yes', 'yes', 'no', 'no'])).find((x) => x.weekEnd === '2027-01-09')!;
  assert.equal(ok.percent, 50);
  assert.equal(ok.under50, false);
  const bad = jan(week('2027-01-04', ['yes', 'no', 'no', 'no'])).find((x) => x.weekEnd === '2027-01-09')!;
  assert.equal(bad.under50, true);
});

test('mix: a missing slot is listed and left out of the percentage', () => {
  const rows = week('2027-01-04', ['yes', 'yes', 'no', 'no']).filter((r) => r.post_date !== '2027-01-05');
  const r = mixReport(rows, '2027-01');
  const w = r.weeks.find((x) => x.platform === 'ig' && x.weekEnd === '2027-01-09')!;
  assert.deepEqual(w.missing, ['2027-01-05']);
  assert.equal(w.posts, 3);
  assert.equal(w.percent, 33);
  assert.equal(r.failed, true);
});

test('mix: a Thursday card counts, and can tip a week under 50%', () => {
  const rows = [...week('2027-01-04', ['yes', 'yes', 'no', 'no']), row('2027-01-07', 'no')];
  const w = jan(rows).find((x) => x.weekEnd === '2027-01-09')!;
  assert.equal(w.posts, 5);
  assert.equal(w.under50, true);
  assert.equal(w.designedCards, 3);
});

test('mix: a carousel is one post, counted by its row (slide 1)', () => {
  const rows = week('2027-01-04', ['yes', 'yes', 'no', 'yes']);
  rows[2] = row('2027-01-06', 'no', { content_type: 'carousel' });
  const w = jan(rows).find((x) => x.weekEnd === '2027-01-09')!;
  assert.equal(w.posts, 4);
  assert.equal(w.withPeople, 3);
});

test('mix: Friday and Sunday rows are reported, not counted', () => {
  const r = mixReport([...week('2027-01-04', ['yes', 'yes', 'yes', 'yes']), row('2027-01-08', 'no'), row('2027-01-10', 'no')], '2027-01');
  assert.equal(r.problems.length, 2);
  assert.equal(r.weeks.find((x) => x.platform === 'ig' && x.weekEnd === '2027-01-09')!.posts, 4);
});

test('mix: platforms are counted separately', () => {
  const rows = [...week('2027-01-04', ['yes', 'yes', 'yes', 'yes']), row('2027-01-06', 'no', { platform: 'li' })];
  const li = mixReport(rows, '2027-01').weeks.find((x) => x.platform === 'li' && x.weekEnd === '2027-01-09')!;
  assert.equal(li.posts, 1);
  assert.equal(li.under50, true);
});

test('mix: re-rendering a card replaces its rows instead of adding them', () => {
  const card = [row('2027-01-06', 'no', { notes: 'card:guests-served' })];
  const once = upsertCardRows([], card).rows;
  const twice = upsertCardRows(once, card).rows;
  assert.equal(twice.length, 1);
});

test('mix: a hand-entered row on the same day is kept, with a warning', () => {
  const photo = row('2027-01-06', 'yes');
  const { rows, warnings } = upsertCardRows([photo], [row('2027-01-06', 'no')]);
  assert.equal(rows.length, 2);
  assert.equal(warnings.length, 1);
});

test('mix: the CSV round-trips, including a comma in the notes', () => {
  const rows = [row('2027-01-06', 'no', { notes: 'card:guests-served, v02' })];
  assert.deepEqual(parseMixCsv(formatMixCsv(rows)), rows);
  assert.throws(() => parseMixCsv('post_date,day\n'), /missing column/);
});
