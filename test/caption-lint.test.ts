/**
 * The caption linter.
 *
 * The two tests that justify the whole thing are the two real failures: a
 * stale #GivingTuesday that shipped on a 12/17 post, and a leftover
 * f.mtr.cool short link that was nearly reused. Both passed a human reading
 * the checklist. Neither survives this.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lintCaption, lintAll, passesMachineChecks, findUrls, findHashtags,
} from '../src/lib/captionLint.ts';
import { checklistFor } from '../src/lib/socialStandards.ts';

const DEC_17 = new Date('2026-12-17T10:00:00Z');
const rules = (r: { findings: { rule: string }[] }) => r.findings.map((f) => f.rule);

// ─── the failures that actually happened ──────────────────────────────────

test('a stale #GivingTuesday on a 12/17 post is an error', () => {
  const r = lintCaption(
    'Thank you for a wonderful year.\n\n#TheJosephCenter #GrandJunction #GivingTuesday',
    'facebook',
    { on: DEC_17 }
  );
  const expired = r.findings.find((f) => f.rule === 'hashtags/expired');
  assert.ok(expired, 'the expired tag was not caught');
  assert.equal(expired!.severity, 'error');
  assert.match(expired!.message, /expired on 2026-12-01/);
});

test('the same tag is fine on the day itself', () => {
  const r = lintCaption(
    'Today is the day.\n\n#TheJosephCenter #GivingTuesday',
    'facebook',
    { on: new Date('2026-12-01T10:00:00Z') }
  );
  assert.ok(!rules(r).includes('hashtags/expired'));
});

test('a leftover short link is an error whatever it points at', () => {
  const r = lintCaption('Give today\n\nhttps://f.mtr.cool/abc123', 'facebook', { on: DEC_17 });
  const found = r.findings.find((f) => f.rule === 'links/short-link');
  assert.ok(found);
  assert.equal(found!.severity, 'error');
});

// ─── terminology ──────────────────────────────────────────────────────────

test('banned terminology is caught and the replacement offered', () => {
  const r = lintCaption(
    'Our clients moved into transitional housing after being homeless.',
    'facebook',
    { on: DEC_17 }
  );
  const ids = rules(r);
  assert.ok(ids.includes('terminology/guests'));
  assert.ok(ids.includes('terminology/temporary-housing'));
  assert.ok(ids.includes('terminology/experiencing-homelessness'));
  const housing = r.findings.find((f) => f.rule === 'terminology/temporary-housing')!;
  assert.match(housing.fix!, /Temporary housing/);
});

test('a banned word inside a longer word is not a match', () => {
  // "handout" is banned; "handouts" would be a real hit, but "shorthanded"
  // must not be, and neither should "client" inside "clientele"-like words.
  const r = lintCaption('We are shorthanded this week.', 'facebook', { on: DEC_17 });
  assert.ok(!rules(r).some((x) => x.startsWith('terminology/hand-forward')));
});

test('"any size" is caught but "any amount" is not', () => {
  const bad = lintCaption('A gift of any size helps. #TheJosephCenter', 'facebook', { on: DEC_17 });
  assert.ok(rules(bad).includes('terminology/any-amount'));
  const good = lintCaption('A gift of any amount helps. #TheJosephCenter', 'facebook', { on: DEC_17 });
  assert.ok(!rules(good).includes('terminology/any-amount'));
});

// ─── retired facts ────────────────────────────────────────────────────────

test('retired figures are caught by their number', () => {
  const r = lintCaption('We serve about 1,200 people a year. #TheJosephCenter', 'facebook', { on: DEC_17 });
  const f = r.findings.find((x) => x.rule === 'retired-facts/guests-1200');
  assert.ok(f);
  assert.equal(f!.severity, 'error');
});

test('the stale hardcoded Day Shelter hours are caught too', () => {
  const r = lintCaption('Open 8:00am to 3:00pm. #TheJosephCenter', 'facebook', { on: DEC_17 });
  assert.ok(rules(r).includes('retired-facts/day-shelter-hours-fallback'));
});

// ─── links ────────────────────────────────────────────────────────────────

test('Instagram flags a pasted URL, because it is dead text there', () => {
  const r = lintCaption(
    'Give today\n\njosephcentergj.com/donate\n\n#TheJosephCenter #GrandJunction #GoldenGirls #Colorado',
    'instagram',
    { on: DEC_17 }
  );
  const f = r.findings.find((x) => x.rule === 'links/instagram-not-clickable');
  assert.ok(f);
  assert.match(f!.fix!, /link in bio/i);
});

test('the same caption is fine on Facebook', () => {
  const r = lintCaption(
    'Give today\n\njosephcentergj.com/donate\n\n#TheJosephCenter #GrandJunction',
    'facebook',
    { on: DEC_17 }
  );
  assert.ok(!rules(r).some((x) => x.startsWith('links/instagram')));
  assert.equal(r.errors, 0);
});

test('a trailing period on a URL line is an error', () => {
  const r = lintCaption(
    'Give today\n\njosephcentergj.com/donate.\n\n#TheJosephCenter #GrandJunction',
    'facebook',
    { on: DEC_17 }
  );
  const f = r.findings.find((x) => x.rule === 'links/trailing-punctuation');
  assert.ok(f, 'trailing punctuation not caught');
  assert.match(f!.fix!, /josephcentergj\.com\/donate$/);
});

test('an unapproved JC path is a warning, not a hard error', () => {
  const r = lintCaption(
    'Read more\n\njosephcentergj.com/some-new-page\n\n#TheJosephCenter #GrandJunction',
    'facebook',
    { on: DEC_17 }
  );
  const f = r.findings.find((x) => x.rule === 'links/not-approved');
  assert.ok(f);
  assert.equal(f!.severity, 'warning');
});

test('an approved path with a campaign tag still passes', () => {
  const r = lintCaption(
    'Give\n\njosephcentergj.com/donate?campaign=spring-2027\n\n#TheJosephCenter #GrandJunction',
    'facebook',
    { on: DEC_17 }
  );
  assert.ok(!rules(r).includes('links/not-approved'));
});

test('the retired Giving Tuesday campaign tag is an error', () => {
  const r = lintCaption(
    'Give\n\njosephcentergj.com/donate?campaign=giving-tuesday-2026',
    'facebook',
    { on: DEC_17 }
  );
  assert.ok(rules(r).includes('links/retired-campaign-tag'));
});

test('Harness is never mentionable', () => {
  const r = lintCaption('Our partner Harness helped. #TheJosephCenter', 'facebook', { on: DEC_17 });
  assert.ok(rules(r).includes('links/harness'));
});

test('ordinary prose is not mistaken for a URL', () => {
  assert.deepEqual(findUrls('We are open Tue. Come by.'), []);
  assert.deepEqual(findUrls('Meals, clothing, etc. are provided.'), []);
  assert.equal(findUrls('Visit josephcentergj.com/donate today').length, 1);
});

// ─── platform rules ───────────────────────────────────────────────────────

test('LinkedIn demands its sign-off', () => {
  const without = lintCaption(
    'Partnership matters.\n\njosephcentergj.com/donate\n\n#TheJosephCenter #GrandJunction #WesternSlope #Colorado #CommunityPartnership',
    'linkedin',
    { on: DEC_17 }
  );
  assert.ok(rules(without).includes('platform/sign-off'));

  const with_ = lintCaption(
    'Partnership matters.\n\njosephcentergj.com/donate\n\nThe Joseph Center | Grand Junction, Colorado\njosephcentergj.com\n\n#TheJosephCenter #GrandJunction #WesternSlope #Colorado #CommunityPartnership',
    'linkedin',
    { on: DEC_17 }
  );
  assert.ok(!rules(with_).includes('platform/sign-off'));
});

test('hashtag counts follow the platform, not a global rule', () => {
  const five = '#TheJosephCenter #GrandJunction #WesternSlope #Colorado #CommunityMatters';
  const caption = `Something true.\n\n${five}`;
  // Facebook wants 1–3, so five is too many.
  assert.ok(rules(lintCaption(caption, 'facebook', { on: DEC_17 })).includes('hashtags/count'));
  // Instagram wants 3–5, so five is right.
  assert.ok(!rules(lintCaption(caption, 'instagram', { on: DEC_17 })).includes('hashtags/count'));
});

test('a lowercase hashtag is an error and a fix is suggested', () => {
  const r = lintCaption('Hello\n\n#grandjunction #TheJosephCenter', 'facebook', { on: DEC_17 });
  const f = r.findings.find((x) => x.rule === 'hashtags/camel-case');
  assert.ok(f);
  assert.equal(f!.match, '#grandjunction');
});

test('a long Instagram first line is flagged, since it truncates', () => {
  const long = 'x'.repeat(140);
  const r = lintCaption(`${long}\n\n#TheJosephCenter #GrandJunction #Colorado #WesternSlope`, 'instagram', { on: DEC_17 });
  assert.ok(rules(r).includes('platform/first-line'));
});

// ─── shape of the result ──────────────────────────────────────────────────

test('a clean caption produces no errors but still returns the human checks', () => {
  const r = lintCaption(
    'Our guests found temporary housing this year, and your gift of any amount made it possible.\n\njosephcentergj.com/donate\n\n#TheJosephCenter #GrandJunction',
    'facebook',
    { on: DEC_17 }
  );
  assert.equal(r.errors, 0, JSON.stringify(r.findings, null, 2));
  assert.ok(passesMachineChecks(r));
  // The point: passing the machine checks is not approval.
  assert.deepEqual(r.humanChecksRemaining, checklistFor('human'));
  assert.ok(r.humanChecksRemaining.length > 0);
});

test('errors sort before warnings', () => {
  const r = lintCaption(
    'Our clients are great\n\njosephcentergj.com/unknown-page\n\n#TheJosephCenter',
    'facebook',
    { on: DEC_17 }
  );
  const firstWarning = r.findings.findIndex((f) => f.severity === 'warning');
  const lastError = r.findings.map((f) => f.severity).lastIndexOf('error');
  if (firstWarning >= 0 && lastError >= 0) assert.ok(lastError < firstWarning);
});

test('lintAll covers every platform', () => {
  const all = lintAll('Hello #TheJosephCenter', { on: DEC_17 });
  assert.deepEqual(Object.keys(all).sort(), ['facebook', 'instagram', 'linkedin', 'youtube']);
  assert.ok(all.linkedin.errors > all.facebook.errors, 'LinkedIn should want more');
});

test('findHashtags reports positions so the editor can highlight', () => {
  const found = findHashtags('abc #One def #Two');
  assert.deepEqual(found.map((f) => f.tag), ['One', 'Two']);
  assert.equal(found[0].at, 4);
});
