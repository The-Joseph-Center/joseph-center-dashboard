/**
 * The "use any time" library: what may go in, what files are called, and
 * which stories' photos may be copied in. Stricter than one post, because a
 * library photo is reused for a year by whoever posts that day.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SHOT_CATEGORIES, LIBRARY_ROOT, RECOGNIZABLE_OPTIONS, CHILDREN_OPTIONS,
  category, libraryFileName, libraryConsent, countMedia, suggestCategory,
} from '../src/lib/photoLibrary.ts';
import { libraryEligible } from '../src/lib/postBriefQueue.ts';
import { COFFEE_CHAT_PROGRAMS, type Answers } from '../src/lib/postBrief.ts';
import { FOLDERS } from '../src/lib/postBriefDrive.ts';

test('the library has its own top-level folder, distinct from the brief tree', () => {
  assert.equal(LIBRARY_ROOT, 'Library — use any time');
  assert.ok(!(Object.values(FOLDERS) as string[]).includes(LIBRARY_ROOT));
  assert.equal(new Set(SHOT_CATEGORIES.map((c) => c.folder)).size, SHOT_CATEGORIES.length, 'folder names unique');
  for (const c of SHOT_CATEGORIES) assert.ok(!/[\\/]/.test(c.folder), `${c.folder} is a safe Drive name`);
});

test('file names: category, month added, three-digit number, original extension', () => {
  const ds = category('day-shelter')!;
  assert.equal(libraryFileName(ds, new Date(2026, 11, 22), 7, '.jpg'), 'Day Shelter 2026-12 007.jpg');
  assert.equal(libraryFileName(category('building')!, new Date(2027, 0, 3), 120, '.mov'), 'The building & team 2027-01 120.mov');
  assert.equal(category('nope'), undefined);
});

test('consent: nobody recognizable, or everyone agreed — never "not sure"', () => {
  assert.equal(libraryConsent('no', 'none').ok, true);
  assert.equal(libraryConsent('release', 'guardian').ok, true);
  assert.equal(libraryConsent('unsure', 'none').ok, false);
  assert.equal(libraryConsent('no', 'unsure').ok, false);
  assert.equal(libraryConsent('', 'none').ok, false);
  assert.equal(libraryConsent('no', 'maybe').ok, false);
  const ok = libraryConsent('release', 'none');
  assert.ok(ok.ok && ok.note.includes('agreed'), 'what was agreed is written onto the file');
  for (const o of [...RECOGNIZABLE_OPTIONS, ...CHILDREN_OPTIONS]) assert.ok(o.label);
});

test('counts photos and clips by type, ignoring anything else', () => {
  assert.deepEqual(countMedia([
    { mimeType: 'image/jpeg' }, { mimeType: 'image/heic' }, { mimeType: 'video/quicktime' }, { mimeType: 'application/pdf' },
  ]), { photos: 2, clips: 1 });
});

test('every program on the story form suggests a real category', () => {
  for (const p of COFFEE_CHAT_PROGRAMS) assert.ok(category(suggestCategory([p])), p);
  assert.equal(suggestCategory(['Golden Girls']), 'golden-girls');
  assert.equal(suggestCategory(['Other', 'Day Shelter']), 'day-shelter', 'first known program wins');
  assert.equal(suggestCategory(undefined), 'building');
});

// ─── From a story ─────────────────────────────────────────────────────────

const story: Answers = {
  kind: 'everyday', programs: ['Food Pantry / Daily Meals'], whatHappened: 'Lunch service.', eventDate: '2026-12-18',
  subject: 'none', media: [{ id: 'file-aaaaaaaa1', name: 'a.jpg', mime: 'image/jpeg' }],
  recognizable: 'no', children: 'no', coffeeChat: 'no',
};

test('a clear story that is ready or posted may add to the library', () => {
  assert.deepEqual(libraryEligible({ state: 'ready', answers: story, everCleared: false }), { ok: true });
  assert.deepEqual(libraryEligible({ state: 'posted', answers: story, everCleared: false }), { ok: true });
});

test('not while on hold, failed or set aside', () => {
  for (const state of ['hold', 'failed', 'filing', 'unused'] as const) {
    assert.equal(libraryEligible({ state, answers: story, everCleared: false }).ok, false, state);
  }
});

test('a story with concerns needs a person to have cleared it', () => {
  const unsure: Answers = { ...story, recognizable: 'not-sure' };
  assert.equal(libraryEligible({ state: 'ready', answers: unsure, everCleared: false }).ok, false);
  assert.equal(libraryEligible({ state: 'ready', answers: unsure, everCleared: true }).ok, true);
});

test('never with children, even with a guardian yes — that was for one post', () => {
  const kids: Answers = { ...story, recognizable: 'yes', consent: 'release', children: 'yes', childConsent: 'yes' };
  const r = libraryEligible({ state: 'posted', answers: kids, everCleared: true });
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /guardian/);
});

test('no photos, nothing to add', () => {
  const { media: _m, recognizable: _r, ...bare } = story;
  assert.equal(libraryEligible({ state: 'ready', answers: bare, everCleared: false }).ok, false);
});
