/**
 * The thank-you list.
 *
 * What these pin is mostly about restraint: who must NOT be written to. A
 * duplicate thank-you reads as a mailing list, and an unreachable address
 * counted as a recipient inflates how many people were actually reached — in
 * the 2026 Colorado Gives file that error would have been 29 of 204 gifts.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecipients, isReachable, greetingNameFor, redactEmail, summarizeRecipients,
  type GiftLike,
} from '../src/lib/thankYou.ts';

const gift = (o: Partial<GiftLike> & { donorEmail: string }): GiftLike => ({
  donorName: 'Jane Doe', grossCents: 5000, givenAt: 1_777_000_000, anonymous: false, ...o,
});

test('the real anonymous placeholder is not a reachable address', () => {
  // Every anonymous gift in the Colorado Gives export carries this literally
  // in the Email column: the bare word, with no '@' anywhere in it.
  assert.equal(isReachable('anonymous'), false);
  assert.equal(isReachable('anonymous@'), false);
  assert.equal(isReachable(''), false);
  assert.equal(isReachable('someone@example.com'), true);
  assert.equal(isReachable('first.last+tag@mail.example.co.uk'), true);
});

test('an address without a dotted domain is not reachable', () => {
  assert.equal(isReachable('someone@localhost'), false);
  assert.equal(isReachable('someone@example.'), false);
  assert.equal(isReachable('two@@example.com'), false);
  assert.equal(isReachable('has space@example.com'), false);
});

test('gifts group into one recipient per person, summed', () => {
  const { recipients } = buildRecipients([
    gift({ donorEmail: 'A@Example.com ', grossCents: 2500, givenAt: 100 }),
    gift({ donorEmail: 'a@example.com', grossCents: 7500, givenAt: 200 }),
    gift({ donorEmail: 'b@example.com', grossCents: 1000, givenAt: 150 }),
  ]);
  assert.equal(recipients.length, 2);
  const a = recipients.find((r) => r.email === 'a@example.com')!;
  assert.equal(a.giftCount, 2);
  assert.equal(a.totalCents, 10000);
  assert.equal(a.firstAt, 100);
  assert.equal(a.lastAt, 200);
  // largest first, so a truncated send loses the smallest
  assert.equal(recipients[0]!.email, 'a@example.com');
});

test('somebody already thanked for this campaign is not thanked again', () => {
  const gifts = [gift({ donorEmail: 'a@example.com' }), gift({ donorEmail: 'b@example.com' })];
  const { recipients, skipped } = buildRecipients(gifts, { alreadyThanked: ['A@EXAMPLE.COM'] });
  assert.deepEqual(recipients.map((r) => r.email), ['b@example.com']);
  const dup = skipped.find((s) => s.reason === 'already-thanked')!;
  assert.equal(dup.count, 1);
});

test('unreachable addresses are reported, not silently dropped', () => {
  const { recipients, skipped } = buildRecipients([
    gift({ donorEmail: 'anonymous', grossCents: 1000 }),
    gift({ donorEmail: 'anonymous', grossCents: 2000 }),
    gift({ donorEmail: 'real@example.com', grossCents: 500 }),
  ]);
  assert.equal(recipients.length, 1);
  const bad = skipped.find((s) => s.reason === 'unreachable-address')!;
  assert.equal(bad.count, 1, 'one distinct address');
  assert.equal(bad.giftCount, 2, 'covering two gifts');
  assert.equal(bad.totalCents, 3000);
});

test('a skipped sample never prints a whole address', () => {
  // No dot in the domain, so it is unreachable and lands in the skipped list.
  const { skipped } = buildRecipients([gift({ donorEmail: 'secretive@localhost' })]);
  const s = skipped.find((x) => x.reason === 'unreachable-address')!;
  assert.deepEqual(s.sample, ['se***@localhost']);
  assert.equal(redactEmail('jane.doe@example.com'), 'ja***@example.com');
  // Nothing resembling an address means nothing to show.
  assert.equal(redactEmail('anonymous'), '***');
});

test('the greeting refuses to guess rather than saying "Hi Anonymous,"', () => {
  assert.equal(greetingNameFor('Anonymous Anonymous'), '');
  assert.equal(greetingNameFor(''), '');
  assert.equal(greetingNameFor('someone@example.com'), '');
  assert.equal(greetingNameFor('  Jane   Doe '), 'Jane');
  assert.equal(greetingNameFor('Jane'), 'Jane');
});

test('a SHOUTED name is softened, because exports are full of them', () => {
  // "ROBERT BOYER" is a real row in the 2026 file.
  assert.equal(greetingNameFor('ROBERT BOYER'), 'Robert');
  assert.equal(greetingNameFor('MARY'), 'Mary');
  // A genuine short initialism is left alone rather than mangled.
  assert.equal(greetingNameFor('Jo Smith'), 'Jo');
});

test('the display name comes from the most recent gift that has one', () => {
  const { recipients } = buildRecipients([
    gift({ donorEmail: 'a@example.com', donorName: 'J Doe', givenAt: 100 }),
    gift({ donorEmail: 'a@example.com', donorName: 'Jane Doe', givenAt: 300 }),
    gift({ donorEmail: 'a@example.com', donorName: 'Anonymous', givenAt: 400 }),
  ]);
  assert.equal(recipients[0]!.name, 'Jane Doe', 'a later placeholder must not win');
  assert.equal(recipients[0]!.greetingName, 'Jane');
});

test('excludeAnonymous is off by default — anonymous is public, not private', () => {
  const g = [gift({ donorEmail: 'a@example.com', anonymous: true })];
  assert.equal(buildRecipients(g).recipients.length, 1);
  assert.equal(buildRecipients(g, { excludeAnonymous: true }).recipients.length, 0);
});

test('the summary counts the same people the send will write to', () => {
  const { recipients } = buildRecipients([
    gift({ donorEmail: 'a@example.com', grossCents: 2500 }),
    gift({ donorEmail: 'b@example.com', grossCents: 2500, donorName: 'Anonymous' }),
    gift({ donorEmail: 'anonymous', grossCents: 9900 }),
  ]);
  const s = summarizeRecipients(recipients);
  assert.equal(s.people, 2);
  assert.equal(s.gifts, 2);
  assert.equal(s.totalCents, 5000, 'the unreachable gift is not in the total');
  assert.equal(s.withoutGreetingName, 1);
});
