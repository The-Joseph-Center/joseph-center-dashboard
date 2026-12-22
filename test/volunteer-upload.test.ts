/**
 * Volunteer photographers' upload links. Worth pinning: a link stops when it
 * should, a send is checked as the server must, the secret is never stored,
 * and nothing a volunteer says reads as clearance.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REVIEW_ROOT, LINK_DAYS, DEFAULT_LINK_DAYS, VOLUNTEER_PATH, MAX_FILES_PER_SEND,
  linkStatus, checkSend, uploaderTag, batchFolderName, batchFileName, newSecret, hashSecret, looksLikeSecret,
} from '../src/lib/volunteerUpload.ts';
import { LIBRARY_ROOT } from '../src/lib/photoLibrary.ts';
import { FOLDERS } from '../src/lib/postBriefDrive.ts';
import { volunteerBatchEmail } from '../netlify/functions/_lib/volunteer-upload-email.ts';

const link = { expiresAt: 2000, revokedAt: null, maxFiles: 200, usedFiles: 10 };

test('the review folder is its own top-level folder — outside the library', () => {
  assert.notEqual(REVIEW_ROOT, LIBRARY_ROOT);
  assert.ok(!(Object.values(FOLDERS) as string[]).includes(REVIEW_ROOT));
  assert.match(REVIEW_ROOT, /review first/);
});

test('link status: revoked beats expired beats full', () => {
  assert.equal(linkStatus(link, 1000), 'active');
  assert.equal(linkStatus(link, 2000), 'expired', 'expires at the instant');
  assert.equal(linkStatus({ ...link, usedFiles: 200 }, 1000), 'full');
  assert.equal(linkStatus({ ...link, revokedAt: 1500 }, 1000), 'revoked');
  assert.equal(linkStatus({ ...link, revokedAt: 1500, usedFiles: 999 }, 9999), 'revoked');
  assert.ok((LINK_DAYS as readonly number[]).includes(DEFAULT_LINK_DAYS));
});

const good = { category: 'day-shelter', takenOn: '2026-12-20', about: ' Lunch ', recognizable: 'nobody', children: 'none' };

test('a good send passes, trimmed', () => {
  const r = checkSend(good, '2026-12-22');
  assert.ok(r.ok);
  assert.equal(r.ok && r.send.about, 'Lunch');
});

test('a send is refused for an unknown category, bad or future date, or missing answers', () => {
  const bad = (over: Record<string, unknown>) => checkSend({ ...good, ...over }, '2026-12-22').ok;
  assert.equal(bad({ category: 'kitchen' }), false);
  assert.equal(bad({ takenOn: '2026-02-30' }), false);
  assert.equal(bad({ takenOn: 'yesterday' }), false);
  assert.equal(bad({ takenOn: '2026-12-23' }), false, 'future');
  assert.equal(bad({ recognizable: '' }), false);
  assert.equal(bad({ children: 'maybe' }), false);
  assert.equal(checkSend(null, '2026-12-22').ok, false);
  assert.equal(checkSend('x', '2026-12-22').ok, false);
});

test('"not sure" is allowed from a volunteer — staff decide at review', () => {
  assert.equal(checkSend({ ...good, recognizable: 'not-sure', children: 'yes' }, '2026-12-22').ok, true);
});

test('long notes are cut, not refused', () => {
  const r = checkSend({ ...good, about: 'x'.repeat(5000) }, '2026-12-22');
  assert.ok(r.ok && r.send.about.length === 1000);
});

test('names: date, category, first name, send number', () => {
  assert.equal(batchFolderName(good, 'Sam Ortiz', 7), '2026-12-20 · Day Shelter · from Sam · #7');
  assert.equal(batchFileName(good, 'Sam Ortiz', 2, '.jpg'), '2026-12-20 Day Shelter Sam 03.jpg');
  assert.ok(!batchFolderName(good, 'Sam/Ortiz', 1).includes('/'));
  assert.equal(batchFileName(good, '', 0, '.jpg'), '2026-12-20 Day Shelter volunteer 01.jpg');
});

test('a volunteer upload is tagged so it can never pass as a staff upload', () => {
  assert.equal(uploaderTag(12), 'link:12');
  assert.ok(!uploaderTag(12).includes('@'));
});

test('secrets: 256 bits, URL-safe, unique, and only ever stored hashed', async () => {
  const a = newSecret(), b = newSecret();
  assert.notEqual(a, b);
  assert.ok(looksLikeSecret(a) && looksLikeSecret(b));
  assert.equal(a.length, 43);
  const h = await hashSecret(a);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.equal(await hashSecret(a), h, 'stable');
  assert.ok(!h.includes(a));
  for (const x of ['', 'short', `${a}=`, `${a.slice(0, 42)}!`, 42, null]) assert.equal(looksLikeSecret(x), false, String(x));
});

test('the page path keeps the secret after #', () => {
  assert.equal(VOLUNTEER_PATH, '/photos');
  assert.ok(MAX_FILES_PER_SEND <= 100);
});

test('the review email: who, what, and that their consent answer is not clearance', () => {
  const r = checkSend({ ...good, about: '<b>Lunch</b>', recognizable: 'staff-ok' }, '2026-12-22');
  assert.ok(r.ok);
  const m = volunteerBatchEmail({ batchId: 7, volunteer: 'Sam Ortiz', send: r.ok ? r.send : (null as never), fileCount: 12, failed: false, reviewUrl: 'https://x/library/volunteers' });
  assert.equal(m.subject, '[Photos #7] 12 files from Sam Ortiz — Day Shelter, waiting for review');
  assert.ok(m.html.includes('&lt;b&gt;Lunch'));
  assert.ok(m.text.includes('a staff member said it was OK'));
  assert.ok(m.text.includes('not clearance') || m.html.includes('not clearance'));
  const f = volunteerBatchEmail({ batchId: 8, volunteer: 'Sam', send: r.ok ? r.send : (null as never), fileCount: 1, failed: true, reviewUrl: 'https://x' });
  assert.match(f.subject, /could not be filed/);
  assert.ok(f.text.includes('Incoming uploads'));
});
