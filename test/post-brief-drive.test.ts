/**
 * Post brief filing: what a brief's folder and files are called, and which
 * status folder they land in. These names are what someone sees in Metricool's
 * Drive picker, where the dashboard cannot help them.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folderLabel, fileLabel, extensionFor, filingPlan, stateFor, tidy, FOLDERS } from '../src/lib/postBriefDrive.ts';
import { checkAnswers, LIMITS, type Answers, type MediaRef } from '../src/lib/postBrief.ts';

const jpg: MediaRef = { id: 'file-aaaaaaaa1', name: 'IMG_4821.JPG', mime: 'image/jpeg' };
const mov: MediaRef = { id: 'file-aaaaaaaa2', name: 'IMG_4822.MOV', mime: 'video/quicktime' };

const housed: Answers = {
  kind: 'milestone', programs: ['Day Shelter'],
  whatHappened: 'Dee signed a lease.', eventDate: '2026-12-18',
  subject: 'Guest', subjectName: 'Dee Martinez', nameDisplay: 'First name only',
  media: [jpg, mov], recognizable: 'yes', consent: 'release', children: 'no',
  coffeeChat: 'no',
};

// ─── Labels ───────────────────────────────────────────────────────────────

test('a folder reads date · program · who · kind · number', () => {
  assert.equal(folderLabel(housed, 42), '2026-12-18 · Day Shelter · Dee · milestone · #42');
});

test('a person is only ever named by first name, and only with agreement', () => {
  assert.equal(folderLabel({ ...housed, nameDisplay: 'none' }, 7), '2026-12-18 · Day Shelter · a guest · milestone · #7');
  assert.ok(!folderLabel(housed, 1).includes('Martinez'));
  assert.ok(!fileLabel(housed, 0, jpg).includes('Martinez'));
});

test('a partner named in agreement is named in full — usually a business', () => {
  const p: Answers = { ...housed, kind: 'partner', subject: 'Donor / Partner', subjectName: 'Alpine Bank' };
  assert.equal(folderLabel(p, 3), '2026-12-18 · Day Shelter · Alpine Bank · partner · #3');
});

test('no one in particular leaves "who" out; "Other" uses what was typed', () => {
  const ev: Answers = { kind: 'event', programs: ['Other'], programsOther: 'Winter coat drive', whatHappened: 'x', eventDate: '2026-12-01', subject: 'none' };
  assert.equal(folderLabel(ev, 5), '2026-12-01 · Winter coat drive · event · #5');
});

test('long program names are shortened, and slashes never reach Drive', () => {
  const a: Answers = { ...housed, programs: ['Family Center / Parent Advocacy', 'Food Pantry / Daily Meals'] };
  assert.equal(folderLabel(a, 9), '2026-12-18 · Family Center & Food Pantry · Dee · milestone · #9');
  const three: Answers = { ...housed, programs: ['Day Shelter', 'Golden Girls', 'Events & Outreach'] };
  assert.match(folderLabel(three, 9), /Day Shelter & others/);
  assert.equal(tidy('a/b\\c   d'), 'a b c d');
});

test('files carry the label and a number, and keep their kind', () => {
  assert.equal(fileLabel(housed, 0, jpg), '2026-12-18 Day Shelter Dee 01.jpg');
  assert.equal(fileLabel(housed, 1, mov), '2026-12-18 Day Shelter Dee 02.mov');
  assert.equal(extensionFor({ name: 'clip', mime: 'video/mp4' }), '.mp4');
  assert.equal(extensionFor({ name: 'noext', mime: '' }), '');
});

// ─── Which folder ─────────────────────────────────────────────────────────

test('only a clear brief is ready; anything else waits on hold', () => {
  assert.equal(stateFor('clear'), 'ready');
  assert.equal(stateFor('needs-care'), 'hold');
  assert.equal(stateFor('blocked'), 'hold');
});

test('the filing plan follows consent', () => {
  assert.equal(filingPlan(housed, 1).state, 'ready');
  assert.equal(filingPlan({ ...housed, consent: 'not-asked' }, 1).state, 'hold');
  assert.equal(filingPlan({ ...housed, children: 'yes' }, 1).state, 'hold');
  assert.deepEqual(filingPlan(housed, 1).files.map((f) => f.name), [
    '2026-12-18 Day Shelter Dee 01.jpg', '2026-12-18 Day Shelter Dee 02.mov',
  ]);
});

test('status folders have the names people will see', () => {
  assert.deepEqual(Object.values(FOLDERS), ['Post briefs', 'Ready to post', 'On hold — check first', 'Posted', 'Not used', 'Incoming uploads']);
});

// ─── Checking a submission ────────────────────────────────────────────────

test('a complete brief passes and comes back unchanged', () => {
  const c = checkAnswers(housed);
  assert.equal(c.ok, true, JSON.stringify(c.problems));
  assert.deepEqual(c.answers, housed);
});

test('unknown keys are dropped, never stored', () => {
  const c = checkAnswers({ ...housed, caption: 'write this!', __proto__x: 1 });
  assert.equal(c.ok, true);
  assert.ok(!('caption' in c.answers));
});

test('a value that is not one of the choices is refused', () => {
  const c = checkAnswers({ ...housed, consent: 'definitely' });
  assert.equal(c.ok, false);
  assert.ok(c.problems.some((p) => p.id === 'consent'));
});

test('answers to hidden questions are removed before storing', () => {
  const c = checkAnswers({ ...housed, kind: 'event', coffeeChat: 'asked-yes', coffeeChatEmail: 'dee@example.com' });
  assert.equal(c.ok, true);
  assert.equal(c.answers.coffeeChat, undefined);
});

test('missing required answers, bad dates and oversized text are all reported', () => {
  assert.deepEqual(checkAnswers({}).problems.map((p) => p.id), ['kind', 'programs', 'whatHappened', 'eventDate', 'subject']);
  assert.ok(checkAnswers({ ...housed, eventDate: '2026-02-30' }).problems.some((p) => p.id === 'eventDate'));
  assert.ok(checkAnswers({ ...housed, whatHappened: 'x'.repeat(LIMITS.longtext + 1) }).problems.some((p) => p.id === 'whatHappened'));
});

test('media must look like Drive files, and repeats are dropped', () => {
  assert.equal(checkAnswers({ ...housed, media: [{ id: '../../etc', name: 'x', mime: '' }] }).ok, false);
  const c = checkAnswers({ ...housed, media: [jpg, jpg, mov] });
  assert.equal((c.answers.media as MediaRef[]).length, 2);
  assert.equal(checkAnswers({ ...housed, media: Array.from({ length: LIMITS.media + 1 }, (_, i) => ({ ...jpg, id: `file-${i}aaaaaaaa` })) }).ok, false);
});

test('a non-object submission is treated as empty, not as a crash', () => {
  for (const bad of [null, 'x', 42, []]) assert.equal(checkAnswers(bad).ok, false);
});
