/**
 * Social card file names (docs/social-image-system-code-handoff.md §3).
 * The examples are the exact names the 1/6/2027 card must produce.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RATIO_SIZE, cardFileName, cardStem, checkSlug, dayCode, monthFolder, nextVersion, parseCardFileName, postFolder, sourceBaseName,
} from '../src/lib/cardNaming.ts';

test('naming: the 1/6 card names match the handoff exactly', () => {
  const base = { postDate: '2027-01-06', slug: 'guests-served' };
  assert.equal(cardFileName({ ...base, platform: 'ig', ratio: '4x5', slide: 1, version: 1, unverified: true }), '2027-01-06_wed_guests-served_ig_4x5_s1_v01_UNVERIFIED.png');
  assert.equal(cardFileName({ ...base, platform: 'ig', ratio: '4x5', slide: 2, version: 1, unverified: false }), '2027-01-06_wed_guests-served_ig_4x5_s2_v01.png');
  assert.equal(cardFileName({ ...base, ratio: '4x5', version: 1, unverified: true }), '2027-01-06_wed_guests-served_4x5_v01_UNVERIFIED.png');
  assert.equal(cardFileName({ ...base, ratio: '1x1', version: 1, unverified: true }), '2027-01-06_wed_guests-served_1x1_v01_UNVERIFIED.png');
  assert.equal(sourceBaseName('2027-01-06', 'guests-served'), '2027-01-06_wed_guests-served');
});

test('naming: the day is the post date’s weekday, and Sunday is refused', () => {
  assert.equal(dayCode('2027-01-09'), 'sat');
  assert.equal(dayCode('2027-01-08'), 'fri');
  assert.throws(() => dayCode('2027-01-10'), /Sunday/);
  assert.throws(() => dayCode('2027-02-30'), /not a real date/);
  assert.throws(() => dayCode('1/6/2027'), /YYYY-MM-DD/);
});

test('naming: every carousel slide carries ig', () => {
  assert.throws(() => cardStem({ postDate: '2027-01-06', slug: 'guests-served', ratio: '4x5', slide: 2 }), /ig tag/);
  assert.throws(() => cardStem({ postDate: '2027-01-06', slug: 'guests-served', platform: 'fb', ratio: '4x5', slide: 1 }), /ig tag/);
});

test('naming: versions are two digits, 1–99', () => {
  const n = { postDate: '2027-01-06', slug: 'guests-served', ratio: '1x1' as const, unverified: false };
  assert.match(cardFileName({ ...n, version: 12 }), /_v12\.png$/);
  assert.throws(() => cardFileName({ ...n, version: 0 }));
  assert.throws(() => cardFileName({ ...n, version: 100 }));
});

test('naming: slugs are 2–4 lowercase kebab words', () => {
  assert.equal(checkSlug('guests-served'), null);
  assert.equal(checkSlug('monthly-partners-thank-you'), null);
  assert.match(checkSlug('guests')!, /2–4/);
  assert.match(checkSlug('one-two-three-four-five')!, /2–4/);
  assert.match(checkSlug('Guests-Served')!, /lowercase/);
  assert.match(checkSlug('guests_served')!, /kebab/);
});

test('naming: month folders sort in calendar order', () => {
  assert.equal(monthFolder('2027-01-06'), '2027/01-jan');
  assert.equal(monthFolder('2027-12-31'), '2027/12-dec');
});

test('naming: parse round-trips, and the stem ignores version and status', () => {
  const name = '2027-01-06_wed_guests-served_ig_4x5_s1_v03_UNVERIFIED.png';
  const p = parseCardFileName(name)!;
  assert.equal(p.slug, 'guests-served');
  assert.equal(p.platform, 'ig');
  assert.equal(p.slide, 1);
  assert.equal(p.version, 3);
  assert.equal(p.unverified, true);
  assert.equal(p.stem, '2027-01-06_wed_guests-served_ig_4x5_s1');
  assert.equal(cardFileName(p), name);
  assert.equal(parseCardFileName('2027-01-06_wed_guests-served_4x5.png'), null);
});

test('naming: the next version counts past files whatever their status', () => {
  const stem = '2027-01-06_wed_guests-served_4x5';
  assert.equal(nextVersion(stem, []), 1);
  assert.equal(nextVersion(stem, ['2027-01-06_wed_guests-served_4x5_v01_UNVERIFIED.png']), 2);
  assert.equal(nextVersion(stem, [
    '2027-01-06_wed_guests-served_4x5_v01_UNVERIFIED.png',
    '2027-01-06_wed_guests-served_4x5_v02.png',
    '2027-01-06_wed_guests-served_1x1_v07.png', // another stem
  ]), 3);
});

test('naming: LinkedIn landscape files and per-post folders', () => {
  const name = cardFileName({ postDate: '2027-01-16', slug: 'one-conversation', platform: 'li', ratio: '191x100', version: 1, unverified: false });
  assert.equal(name, '2027-01-16_sat_one-conversation_li_191x100_v01.png');
  assert.equal(parseCardFileName(name)?.ratio, '191x100');
  assert.deepEqual(RATIO_SIZE['191x100'], { width: 1200, height: 627 });
  assert.equal(postFolder('2027-01-16', 'one-conversation'), '2027-01-16_sat_one-conversation');
  assert.notEqual(postFolder('2027-01-06', 'guests-served').slice(0, 14), postFolder('2027-01-16', 'one-conversation').slice(0, 14));
});
