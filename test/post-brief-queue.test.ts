/**
 * The post brief queue's rules. The point of them: nothing posts from "On
 * hold" without a person saying what they checked, and whoever picks a brief
 * up next can see what happened to it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS, FOLDER_STATES, OPEN_STATES, STATE_LABELS, STUCK_AFTER_SECONDS,
  answerLines, availableActions, checkFolder, daysSince, decide, reopenState, sortQueue,
  type BriefFacts, type FolderState, type QueueState,
} from '../src/lib/postBriefQueue.ts';
import { FOLDERS } from '../src/lib/postBriefDrive.ts';
import type { Answers, MediaRef } from '../src/lib/postBrief.ts';

const jpg: MediaRef = { id: 'file-aaaaaaaa1', name: 'IMG_4821.JPG', mime: 'image/jpeg' };

const clear: Answers = {
  kind: 'milestone', programs: ['Day Shelter'], whatHappened: 'Dee signed a lease.', eventDate: '2026-12-18',
  subject: 'Guest', subjectName: 'Dee', nameDisplay: 'First name only',
  media: [jpg], recognizable: 'yes', consent: 'release', children: 'no', coffeeChat: 'no',
};
const blocked: Answers = { ...clear, consent: 'not-asked' };
const coffeeYes: Answers = { ...clear, coffeeChat: 'asked-yes', coffeeChatEmail: 'dee@example.org' };

const brief = (state: QueueState, over: Partial<BriefFacts> = {}): BriefFacts => ({
  state, answers: clear, claimedBy: null, coffeeChat: null, idleSeconds: 60, everCleared: false, ...over,
});

test('every state has a label, and every folder state a Drive folder', () => {
  for (const s of ['filing', 'ready', 'hold', 'posted', 'unused', 'failed'] as QueueState[]) assert.ok(STATE_LABELS[s]);
  for (const s of FOLDER_STATES) assert.ok(FOLDERS[s], s);
});

test('a brief on hold cannot be marked posted — it must be cleared first', () => {
  const d = decide('posted', brief('hold', { answers: blocked }), '');
  assert.equal(d.ok, false);
  assert.match((d as { reason: string }).reason, /Clear it first/);
});

test('clearing needs a note saying what was checked', () => {
  assert.equal(decide('clear', brief('hold'), '  ').ok, false);
  assert.deepEqual(decide('clear', brief('hold'), 'Release on file'), { ok: true, to: 'ready', claim: 'keep' });
});

test('putting on hold and setting aside need a reason; posting does not', () => {
  assert.equal(decide('hold', brief('ready'), '').ok, false);
  assert.equal(decide('unused', brief('ready'), '').ok, false);
  assert.deepEqual(decide('posted', brief('ready'), ''), { ok: true, to: 'posted', claim: 'clear' });
  for (const a of Object.values(ACTIONS)) {
    if (a.noteRequired) assert.ok(a.notePrompt, `${a.id} asks for a note, so it must say what for`);
  }
});

test('notes are capped', () => {
  assert.equal(decide('note', brief('ready'), 'x'.repeat(1001)).ok, false);
});

test('unknown actions are refused', () => {
  assert.equal(decide('delete', brief('ready'), '').ok, false);
});

test('coming back goes to hold unless it is clear or a person cleared it', () => {
  assert.equal(reopenState('clear', false), 'ready');
  assert.equal(reopenState('blocked', false), 'hold');
  assert.equal(reopenState('blocked', true), 'ready');
  assert.deepEqual(decide('reopen', brief('unused', { answers: blocked }), ''), { ok: true, to: 'hold', claim: 'keep' });
  assert.deepEqual(decide('reopen', brief('posted', { answers: blocked, everCleared: true }), ''), { ok: true, to: 'ready', claim: 'keep' });
});

test('refiling is for failed briefs, or ones stuck "being filed"', () => {
  assert.equal(decide('refile', brief('ready'), '').ok, false);
  assert.equal(decide('refile', brief('failed'), '').ok, true);
  assert.equal(decide('refile', brief('filing', { idleSeconds: 30 }), '').ok, false, 'still running, probably');
  assert.equal(decide('refile', brief('filing', { idleSeconds: STUCK_AFTER_SECONDS }), '').ok, true);
  assert.deepEqual(decide('refile', brief('failed', { answers: blocked }), ''), { ok: true, to: 'hold', claim: 'keep' });
});

test('a claim locks nothing: anyone can take a brief over', () => {
  const theirs = brief('ready', { claimedBy: 'khira@example.org' });
  assert.deepEqual(decide('claim', theirs, ''), { ok: true, to: null, claim: 'set' });
  assert.ok(availableActions(theirs, 'eric@example.org').includes('posted'), 'their claim does not stop me posting');
  assert.ok(!availableActions(theirs, 'eric@example.org').includes('release'), 'only the claimer lets go');
  const mine = brief('ready', { claimedBy: 'eric@example.org' });
  assert.ok(availableActions(mine, 'eric@example.org').includes('release'));
  assert.ok(!availableActions(mine, 'eric@example.org').includes('claim'));
});

test('posting or setting aside ends the claim', () => {
  assert.equal((decide('posted', brief('ready', { claimedBy: 'a@b.org' }), '') as { claim: string }).claim, 'clear');
  assert.equal((decide('unused', brief('hold', { claimedBy: 'a@b.org' }), 'dup') as { claim: string }).claim, 'clear');
});

test('closed briefs offer only coming back and notes', () => {
  assert.deepEqual(availableActions(brief('posted'), 'me@x.org'), ['reopen', 'note']);
  assert.deepEqual(availableActions(brief('unused'), 'me@x.org'), ['reopen', 'note']);
});

test('the hold buttons never include posting', () => {
  const acts = availableActions(brief('hold', { answers: blocked }), 'me@x.org');
  assert.ok(acts.includes('clear'));
  assert.ok(!acts.includes('posted'));
});

test('Coffee Chat follow-up only where there is one, and only once', () => {
  assert.equal(decide('coffee-invited', brief('ready'), '').ok, false);
  assert.deepEqual(decide('coffee-invited', brief('ready', { answers: coffeeYes }), ''),
    { ok: true, to: null, claim: 'keep', coffeeChat: 'invited' });
  assert.equal(decide('coffee-not-now', brief('ready', { answers: coffeeYes }), '').ok, false, 'needs a reason');
  assert.equal(decide('coffee-invited', brief('posted', { answers: coffeeYes, coffeeChat: 'invited' }), '').ok, false);
  // Follow-up can still happen after the post went out.
  assert.equal(decide('coffee-invited', brief('posted', { answers: coffeeYes }), '').ok, true);
});

test('answers read as labels, hidden questions left out', () => {
  const lines = answerLines({ ...clear, coffeeChatEmail: 'stale@example.org' });
  const by = Object.fromEntries(lines.map((l) => [l.id, l.value]));
  assert.equal(by.media, '1 file');
  assert.equal(by.nameDisplay, 'Yes, by first name');
  assert.ok(!('coffeeChatEmail' in by), 'hidden when Coffee Chat is no');
  assert.ok(lines.every((l) => l.prompt && l.value));
});

test('folders: missing, moved by hand, or fine', () => {
  const where = new Map<string, FolderState>([['f1', 'ready'], ['f2', 'hold']]);
  assert.deepEqual(checkFolder('ready', 'f1', where), { status: 'ok' });
  assert.deepEqual(checkFolder('ready', 'f2', where), { status: 'elsewhere', in: 'hold' });
  assert.deepEqual(checkFolder('ready', 'gone', where), { status: 'missing' });
  assert.deepEqual(checkFolder('ready', null, where), { status: 'none' });
  assert.deepEqual(checkFolder('failed', 'f1', where), { status: 'ok' }, 'no folder state to disagree with');
});

test('problems first, then hold, then ready; oldest event first within each', () => {
  const rows = [
    { id: 1, state: 'ready' as QueueState, eventDate: '2026-12-10' },
    { id: 2, state: 'hold' as QueueState, eventDate: '2026-12-15' },
    { id: 3, state: 'ready' as QueueState, eventDate: '2026-12-01' },
    { id: 4, state: 'failed' as QueueState, eventDate: '2026-12-20' },
    { id: 5, state: 'ready' as QueueState, eventDate: null },
  ];
  assert.deepEqual(sortQueue(rows).map((r) => r.id), [4, 2, 3, 1, 5]);
  assert.ok(OPEN_STATES.includes('failed') && !OPEN_STATES.includes('posted'));
});

test('days since an event, by calendar day', () => {
  const today = new Date(2026, 11, 22, 23, 30);
  assert.equal(daysSince('2026-12-22', today), 0);
  assert.equal(daysSince('2026-12-08', today), 14);
  assert.equal(daysSince('2026-12-24', today), -2);
  assert.equal(daysSince(null, today), null);
  assert.equal(daysSince('Dec 8', today), null);
});
