/**
 * The photo library list — the same data that names the shared drive's
 * library folders and prints the volunteer photographers' shot list.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHOT_CATEGORIES, PHOTO_RULES, PHOTO_SPECS, totals } from '../src/lib/photoLibrary.ts';

test('folder names are unique, and safe as Drive folder names', () => {
  const names = SHOT_CATEGORIES.map((c) => c.folder);
  assert.equal(new Set(names).size, names.length);
  for (const n of names) assert.ok(!/[\/\\]/.test(n), `${n} contains a slash`);
  const ids = SHOT_CATEGORIES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('every program asks for something, and the totals add up', () => {
  for (const c of SHOT_CATEGORIES) {
    assert.ok(c.photos > 0 && c.shots.length > 0, c.id);
    assert.ok(c.clips >= 0, c.id);
  }
  const t = totals();
  assert.equal(t.photos, SHOT_CATEGORIES.reduce((n, c) => n + c.photos, 0));
  assert.equal(t.clips, SHOT_CATEGORIES.reduce((n, c) => n + c.clips, 0));
});

test('Golden Girls has the most, because Tuesday is its slot every week', () => {
  const gg = SHOT_CATEGORIES.find((c) => c.id === 'golden-girls')!;
  for (const c of SHOT_CATEGORIES) assert.ok(gg.photos >= c.photos, c.id);
});

test('children and IFS clients keep their cautions', () => {
  const family = SHOT_CATEGORIES.find((c) => c.id === 'family-center')!;
  assert.match(family.caution ?? '', /parent or guardian/);
  const ifs = SHOT_CATEGORIES.find((c) => c.id === 'ifs')!;
  assert.match(ifs.caution ?? '', /never photograph a client/i);
  // No IFS shot may put a client in frame.
  for (const s of ifs.shots) assert.ok(!/client|guest/i.test(s), s);
  assert.ok(PHOTO_RULES.some((r) => /parent or guardian/.test(r)));
});

test('nothing internal reaches a sheet written for volunteers', () => {
  const all = [
    ...SHOT_CATEGORIES.flatMap((c) => [c.folder, ...c.shots, c.caution ?? '']),
    ...PHOTO_RULES,
    ...PHOTO_SPECS.flatMap((s) => [s.label, s.text]),
  ].join(' ');
  assert.ok(!/hashtag|#\w|metricool|okta|dashboard|brief/i.test(all));
});
