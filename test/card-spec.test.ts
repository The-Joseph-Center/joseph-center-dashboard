/**
 * Social card validation and the verification gate
 * (docs/social-image-system-code-handoff.md §5–6). The fixture is the real
 * 1/6/2027 card file, so a change to it that breaks a rule fails here first.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { expandCard, mixRowsFor, type CardFile } from '../src/lib/cardSpec.ts';
import { factById } from '../src/lib/socialStandards.ts';

const CARD: CardFile = JSON.parse(readFileSync(new URL('../social-cards/2027/01-jan/2027-01-06_wed_plates-served.json', import.meta.url), 'utf8'));
const SLUG = 'plates-served';
const clone = (): CardFile => structuredClone(CARD);

test('card: the 1/6 card expands to FB files, the IG carousel and one LinkedIn landscape file', () => {
  const { jobs, errors } = expandCard(CARD, SLUG);
  assert.deepEqual(errors, []);
  const names = jobs.map((j) => `${j.stem}${j.unverified ? ' UNVERIFIED' : ''}`).sort();
  assert.deepEqual(names, [
    '2027-01-06_wed_plates-served_fb_1x1',
    '2027-01-06_wed_plates-served_fb_4x5',
    '2027-01-06_wed_plates-served_ig_4x5_s1',
    '2027-01-06_wed_plates-served_ig_4x5_s2',
    '2027-01-06_wed_plates-served_ig_4x5_s3',
    '2027-01-06_wed_plates-served_li_191x100',
  ]);
});

test('card: without a carousel, FB and IG share untagged files and LinkedIn gets its own', () => {
  const c = clone();
  delete c.carousel;
  const { jobs, errors } = expandCard(c, SLUG);
  assert.deepEqual(errors, []);
  assert.deepEqual(jobs.map((j) => `${j.stem}:${j.use}`).sort(), [
    '2027-01-06_wed_plates-served_1x1:FB / IG',
    '2027-01-06_wed_plates-served_4x5:FB / IG',
    '2027-01-06_wed_plates-served_li_191x100:LI',
  ]);
  c.platforms = ['li'];
  assert.deepEqual(expandCard(c, SLUG).jobs.map((j) => j.stem), ['2027-01-06_wed_plates-served_li_191x100']);
});

test('card: the 1/6 card is verified, on the 2026 plates figure', () => {
  assert.equal(CARD.status, 'verified');
  assert.equal(CARD.source?.fact, 'plates-served-2026');
  assert.equal(factById('plates-served-2026')?.confidence, 'verified');
  assert.ok(expandCard(CARD, SLUG).jobs.every((j) => !j.unverified));
});

test('card: an unverified fact cannot be marked verified (the old 5,600 guests figure)', () => {
  assert.equal(factById('guests-annually')?.confidence, 'unverified', 'if this fails, the fact was verified: update this test');
  const c = clone();
  c.status = 'verified';
  c.source = { fact: 'guests-annually', period: '2025', verified_by: 'Eric', verified_on: '2026-12-29' };
  const { errors } = expandCard(c, SLUG);
  assert.ok(errors.some((e) => /guests-annually" is unverified/.test(e)), errors.join('\n'));
});

test('card: "verified" is refused without verified_by and verified_on', () => {
  const c = clone();
  c.source = { fact: 'counties', period: '2026', verified_by: null, verified_on: null };
  c.status = 'verified';
  const { errors } = expandCard(c, SLUG);
  assert.ok(errors.some((e) => /verified_by is empty/.test(e) && /verified_on is empty/.test(e)), errors.join('\n'));
});

test('card: a verified fact with a named checker renders without _UNVERIFIED', () => {
  const c = clone();
  c.source = { fact: 'counties', period: '2026', verified_by: 'Eric', verified_on: '2026-12-29' };
  c.status = 'verified';
  const { jobs, errors } = expandCard(c, SLUG);
  assert.deepEqual(errors, []);
  assert.ok(jobs.filter((j) => j.slide !== 2 && j.slide !== 3).every((j) => !j.unverified));
});

test('card: an unknown or retired fact is an error, not a warning', () => {
  const c = clone();
  c.source!.fact = 'no-such-fact';
  assert.ok(expandCard(c, SLUG).errors.some((e) => /not a fact/.test(e)));
  c.source!.fact = 'guests-1200';
  assert.ok(expandCard(c, SLUG).errors.some((e) => /retired/.test(e)));
});

test('card: a figure with no source block is refused', () => {
  const c = clone();
  delete c.carousel![1].source;
  const { errors } = expandCard(c, SLUG);
  assert.ok(errors.some((e) => /slide 2: states a figure/.test(e)), errors.join('\n'));
});

test('card: banned wording and retired figures are caught on the card itself', () => {
  const c = clone();
  c.carousel![1].data!.headline = '100% donor funded. No government grants.';
  assert.ok(expandCard(c, SLUG).errors.some((e) => /not language we use/.test(e)));
  const d = clone();
  d.data.figure = '1,200';
  assert.ok(expandCard(d, SLUG).errors.some((e) => /retired figure/.test(e)));
});

test('card: Fridays and Sundays are refused', () => {
  const c = clone();
  c.post_date = '2027-01-08';
  assert.ok(expandCard(c, SLUG).errors.some((e) => /YouTube only/.test(e)));
  c.post_date = '2027-01-10';
  assert.ok(expandCard(c, SLUG).errors.some((e) => /Sunday/.test(e)));
});

test('card: statement headlines are 14 words or fewer, and fields must belong to the template', () => {
  const c = clone();
  c.carousel![1].data!.headline = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen';
  c.carousel![1].source = undefined;
  assert.ok(expandCard(c, SLUG).errors.some((e) => /15 words/.test(e)));
  const d = clone();
  d.data.subtitle = 'x';
  assert.ok(expandCard(d, SLUG).errors.some((e) => /data.subtitle is not a stat field/.test(e)));
});

test('card: carousel slides must be Instagram-only and in order', () => {
  const c = clone();
  c.carousel![2].platforms = ['fb'];
  assert.ok(expandCard(c, SLUG).errors.some((e) => /Instagram-only/.test(e)));
  const d = clone();
  d.carousel![2].slide = 4;
  assert.ok(expandCard(d, SLUG).errors.some((e) => /numbered 1, 2, 3/.test(e)));
});

test('card: mix rows are one per platform, IG counted as a carousel', () => {
  const rows = mixRowsFor(CARD, SLUG);
  assert.deepEqual(rows.map((r) => `${r.platform}:${r.content_type}:${r.people_in_frame}`), ['fb:card:no', 'ig:carousel:no', 'li:card:no']);
});
