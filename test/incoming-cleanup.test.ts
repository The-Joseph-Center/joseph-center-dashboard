/**
 * Clearing "Incoming uploads". The rule that matters most: nothing waiting to
 * be filed is ever trashed, however old.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanupPlan, mediaIdsOf, GRACE_DAYS, MAX_PER_RUN, type IncomingFile } from '../src/lib/incomingCleanup.ts';

const now = new Date('2026-12-30T09:30:00Z');
const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();
const file = (id: string, age: number, uploadedBy: string | null = 'kim@josephcentergj.com'): IncomingFile =>
  ({ id, name: `${id}.jpg`, createdTime: daysAgo(age), uploadedBy });
const none = { fileIds: new Set<string>(), uploaders: new Set<string>() };

test('two weeks of grace — a draft can be finished after a week off', () => {
  assert.equal(GRACE_DAYS, 14);
  const { trash, kept } = cleanupPlan([file('a', 13.9), file('b', 14.1), file('c', 60)], now, none);
  assert.deepEqual(trash.map((f) => f.id), ['c', 'b'], 'oldest first');
  assert.deepEqual(kept.map((k) => [k.file.id, k.reason]), [['a', 'recent']]);
});

test("a failed story's files are never trashed", () => {
  const { trash, kept } = cleanupPlan([file('waiting', 90), file('stray', 90)], now, { ...none, fileIds: new Set(['waiting']) });
  assert.deepEqual(trash.map((f) => f.id), ['stray']);
  assert.deepEqual(kept.map((k) => k.reason), ['story-waiting']);
});

test("everything from a volunteer link with a failed send is kept", () => {
  const files = [file('v1', 30, 'link:3'), file('v2', 30, 'link:3'), file('other', 30, 'link:4')];
  const { trash, kept } = cleanupPlan(files, now, { ...none, uploaders: new Set(['link:3']) });
  assert.deepEqual(trash.map((f) => f.id), ['other']);
  assert.deepEqual(kept.map((k) => k.reason), ['volunteer-waiting', 'volunteer-waiting']);
});

test('a file with no readable date is kept, not guessed at', () => {
  const { trash } = cleanupPlan([{ id: 'x', name: 'x', createdTime: 'garbage', uploadedBy: null }], now, none);
  assert.equal(trash.length, 0);
});

test('one run trashes at most a capped number, oldest first', () => {
  const many = Array.from({ length: MAX_PER_RUN + 3 }, (_, i) => file(`f${i}`, 20 + i));
  const { trash, kept } = cleanupPlan(many, now, none);
  assert.equal(trash.length, MAX_PER_RUN);
  assert.equal(kept.filter((k) => k.reason === 'over-limit').length, 3);
  assert.equal(trash[0]!.id, `f${MAX_PER_RUN + 2}`, 'the stalest go first');
});

test('reading media ids from stored answers tolerates anything', () => {
  assert.deepEqual(mediaIdsOf(JSON.stringify({ media: [{ id: 'a1' }, { id: 'b2', name: 'x' }] })), ['a1', 'b2']);
  assert.deepEqual(mediaIdsOf(JSON.stringify({ media: [null, 3, { name: 'no id' }] })), []);
  assert.deepEqual(mediaIdsOf(JSON.stringify({})), []);
  assert.deepEqual(mediaIdsOf('not json'), []);
});
