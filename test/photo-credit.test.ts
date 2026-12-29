/**
 * Volunteer photographer credit. The photographer decides how they are named;
 * a link is used only after staff approve it; Instagram gets a handle because
 * its captions do not link URLs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkCreditInput, creditLines, creditSummary, displayUrl, linkStatusAfterSave, normalizeCreditUrl, normalizeInstagram,
  type PhotoCredit,
} from '../src/lib/photoCredit.ts';

const base: PhotoCredit = { choice: 'credit', name: 'Raven', url: 'https://ravenphoto.com', instagram: 'raven.photo', linkStatus: 'approved' };

test('credit: links are tidied to https, with tracking removed', () => {
  assert.deepEqual(normalizeCreditUrl('ravenphoto.com'), { url: 'https://ravenphoto.com' });
  assert.deepEqual(normalizeCreditUrl(' http://www.ravenphoto.com/work/?utm_source=ig#top '), { url: 'https://www.ravenphoto.com/work' });
  assert.equal(displayUrl('https://www.ravenphoto.com/work'), 'ravenphoto.com/work');
});

test('credit: links that hide or misplace their destination are refused', () => {
  for (const bad of ['bit.ly/abc', 'https://f.mtr.cool/x', 'javascript:alert(1)', 'https://user:pw@site.com', 'not a link', 'https://localhost']) {
    assert.ok('reason' in normalizeCreditUrl(bad), bad);
  }
  assert.match((normalizeCreditUrl('instagram.com/raven') as { reason: string }).reason, /Instagram box/);
});

test('credit: Instagram handles accept @, bare, or a profile link', () => {
  for (const s of ['@Raven.Photo', 'raven.photo', 'https://www.instagram.com/raven.photo/', 'instagram.com/raven.photo?igshid=x']) {
    assert.deepEqual(normalizeInstagram(s), { handle: 'raven.photo' }, s);
  }
  for (const bad of ['raven photo', '.raven', 'raven..photo', 'a'.repeat(31)]) assert.ok('reason' in normalizeInstagram(bad), bad);
});

test('credit: "don\'t credit me" needs nothing else, and gives no credit line', () => {
  const r = checkCreditInput({ choice: 'none', name: '', url: 'garbage' }, 'Raven');
  assert.ok('credit' in r);
  assert.equal(creditLines({ ...r.credit, linkStatus: null }), null);
  assert.equal(creditLines({ ...base, choice: null }), null, 'not answered yet: no credit either');
});

test('credit: a choice and a name are required; links and handles stay in their own boxes', () => {
  assert.ok('reason' in checkCreditInput({}, 'Raven'));
  assert.ok('reason' in checkCreditInput({ choice: 'credit', name: '  ' }, 'Raven'));
  assert.match((checkCreditInput({ choice: 'credit', name: 'Raven @raven.photo' }, 'Raven') as { reason: string }).reason, /own boxes/);
  const ok = checkCreditInput({ choice: 'credit', name: ' Raven  M. ', url: 'ravenphoto.com', instagram: '@raven.photo' }, 'Raven');
  assert.deepEqual(ok, { credit: { choice: 'credit', name: 'Raven M.', url: 'https://ravenphoto.com', instagram: 'raven.photo' } });
});

test('credit: per-platform lines — links on FB/LI, a handle on Instagram', () => {
  assert.deepEqual(creditLines(base), {
    facebook: '📷 Photo: Raven · ravenphoto.com',
    linkedin: '📷 Photo: Raven · ravenphoto.com',
    instagram: '📷 Photo: @raven.photo',
  });
  assert.equal(creditLines({ ...base, instagram: null })!.instagram, '📷 Photo: Raven', 'no handle: name only on Instagram');
});

test('credit: an unapproved or rejected link is never used', () => {
  for (const linkStatus of ['pending', 'rejected'] as const) {
    assert.deepEqual(creditLines({ ...base, linkStatus }), {
      facebook: '📷 Photo: Raven', linkedin: '📷 Photo: Raven', instagram: '📷 Photo: Raven',
    }, linkStatus);
  }
});

test('credit: changing a link sends it back for approval; keeping it does not', () => {
  const before = { url: 'https://ravenphoto.com', instagram: 'raven.photo', linkStatus: 'approved' as const };
  assert.equal(linkStatusAfterSave(before, { url: 'https://ravenphoto.com', instagram: 'raven.photo' }), 'approved');
  assert.equal(linkStatusAfterSave(before, { url: 'https://other.com', instagram: 'raven.photo' }), 'pending');
  assert.equal(linkStatusAfterSave(before, { url: 'https://ravenphoto.com', instagram: null }), 'pending');
  assert.equal(linkStatusAfterSave(before, { url: null, instagram: null }), null);
  assert.equal(linkStatusAfterSave({ url: null, instagram: null, linkStatus: null }, { url: 'https://x.com', instagram: null }), 'pending');
});

test('credit: the summary says what was chosen and where the link stands', () => {
  assert.equal(creditSummary({ ...base, choice: null }), 'Not answered yet');
  assert.equal(creditSummary({ ...base, choice: 'none' }), 'Asked not to be credited');
  assert.equal(creditSummary(base), 'Credit as Raven · ravenphoto.com, @raven.photo');
  assert.equal(creditSummary({ ...base, linkStatus: 'pending' }), 'Credit as Raven · ravenphoto.com, @raven.photo (link waiting for approval)');
});

import { creditFromRow } from '../src/lib/photoCredit.ts';

test('credit: a row from before the migration reads as "not answered yet", named as staff typed it', () => {
  const c = creditFromRow({ name: 'Raven' });
  assert.deepEqual(c, { choice: null, name: 'Raven', url: null, instagram: null, linkStatus: null });
  assert.equal(creditLines(c), null);
});

test('credit: a saved row round-trips', () => {
  const c = creditFromRow({ name: 'Raven X', credit_choice: 'credit', credit_name: 'Raven', credit_url: 'https://ravenphoto.com', credit_instagram: 'raven.photo', credit_link_status: 'approved' });
  assert.deepEqual(c, base);
  assert.equal(creditFromRow({ name: 'R', credit_choice: 'bogus', credit_link_status: 'bogus' }).choice, null);
});
