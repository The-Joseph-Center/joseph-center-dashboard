/**
 * The social media standards data.
 *
 * These tests are the point of moving the standards out of a document. Brand
 * guide v1.0 went wrong in six ways in eleven months and nothing noticed,
 * because a document cannot check itself. This file is what notices: a fact
 * without a source, a hashtag that cannot expire, an Okta group that does not
 * exist. Each test pins a failure that actually happened or nearly happened.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SOCIAL_OKTA_GROUP, SITE_ORIGIN, TERMINOLOGY, APPROVED_LINKS, BANNED_LINK_PATTERNS,
  PLATFORMS, HASHTAGS, HASHTAG_GROUPS, FACTS, RETIRED_FACTS, CHECKLIST, WEEKLY_RHYTHM,
  urlFor, platformRule, factById, usableFacts, settledTerminology,
  activeHashtags, bannedPhrases, checklistFor, LINK_GROUPS, publishedLinks,
  BIO_LINK_PATH, BIO_LINK_URL,
} from '../src/lib/socialStandards.ts';
import { RULES } from '../src/lib/capabilities.ts';

const ids = (xs: { id: string }[]) => xs.map((x) => x.id);
const dupes = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) !== i);

test('no collection repeats an id', () => {
  for (const [name, coll] of [
    ['terminology', TERMINOLOGY], ['links', APPROVED_LINKS],
    ['banned patterns', BANNED_LINK_PATTERNS], ['platforms', PLATFORMS],
    ['checklist', CHECKLIST],
  ] as const) {
    assert.deepEqual(dupes(ids(coll as { id: string }[])), [], `${name} has duplicate ids`);
  }
  // Facts and retired facts share one namespace, because `useInstead` and the
  // linter both look across the two.
  assert.deepEqual(dupes([...ids(FACTS), ...ids(RETIRED_FACTS)]), []);
  assert.deepEqual(dupes(HASHTAGS.map((h) => h.tag)), []);
});

// The group named in the handoff document — "Social Media Manager" — does not
// exist. Gating a dashboard section on it would have failed the capability
// check at runtime, with nothing to explain why.
test('the social Okta group is one capabilities.ts actually grants', () => {
  const granted = new Set(
    Object.values(RULES).flatMap((v) => (v === '*' ? [] : v))
  );
  assert.ok(
    granted.has(SOCIAL_OKTA_GROUP),
    `${SOCIAL_OKTA_GROUP} is not granted any capability — check the exact group name`
  );
  assert.ok(!granted.has('Social Media Manager'), 'that group does not exist');
});

test('every fact carries a source and an ISO verification date', () => {
  for (const f of [...FACTS, ...RETIRED_FACTS]) {
    assert.ok(f.source.trim().length > 0, `${f.id} has no source`);
    assert.match(f.verifiedOn, /^\d{4}-\d{2}-\d{2}$/, `${f.id} has no ISO date`);
    assert.ok(!Number.isNaN(Date.parse(f.verifiedOn)), `${f.id} date is not real`);
  }
});

test('retired facts point somewhere, so the linter can suggest a replacement', () => {
  for (const f of RETIRED_FACTS) {
    assert.equal(f.confidence, 'retired', `${f.id} is in RETIRED_FACTS but not marked retired`);
    assert.ok(f.useInstead || f.note, `${f.id} says what is wrong but not what to do`);
    if (f.useInstead) {
      assert.ok(factById(f.useInstead), `${f.id} points at missing fact ${f.useInstead}`);
    }
  }
});

test('unverified facts are withheld from public use', () => {
  const usable = usableFacts();
  assert.ok(usable.length > 0);
  assert.ok(
    usable.every((f) => f.confidence === 'verified'),
    'usableFacts leaked an unverified or retired fact'
  );
  // The 5,600 figure is repeated in our own documents with no primary source.
  // It must not reach a caption until someone verifies it.
  assert.ok(!ids(usable).includes('guests-annually'));
});

// A stale #GivingTuesday was found on a 12/17 post. A date-bound tag with no
// expiry cannot be caught, so the type permits it but this forbids it.
test('every date-bound hashtag has an expiry, and expires', () => {
  for (const h of HASHTAGS) {
    if (h.dateBound) {
      assert.ok(h.validUntil, `#${h.tag} is date-bound with no validUntil`);
      assert.match(h.validUntil!, /^\d{4}-\d{2}-\d{2}$/);
    }
  }
  const after = activeHashtags(new Date('2026-12-17T12:00:00Z'));
  assert.ok(
    !after.some((h) => h.tag === 'GivingTuesday'),
    '#GivingTuesday is still active on 12/17 — the exact failure this pins'
  );
  const during = activeHashtags(new Date('2026-12-01T09:00:00Z'));
  assert.ok(during.some((h) => h.tag === 'GivingTuesday'));
});

test('every hashtag is CamelCase', () => {
  for (const h of HASHTAGS) {
    assert.ok(!h.tag.startsWith('#'), `${h.tag} should not include the hash`);
    assert.match(h.tag, /^[A-Z][A-Za-z0-9]*$/, `#${h.tag} is not CamelCase`);
    assert.notEqual(h.tag, h.tag.toLowerCase(), `#${h.tag} is all lowercase`);
  }
});

test('approved links are paths, not full URLs, and resolve through urlFor', () => {
  for (const l of APPROVED_LINKS) {
    assert.ok(l.path.startsWith('/'), `${l.id} is not a path`);
    assert.ok(!l.path.includes('josephcentergj.com'), `${l.id} hardcodes the origin`);
    assert.ok(!l.path.endsWith('/'), `${l.id} has a trailing slash`);
    assert.equal(urlFor(l.id), `${SITE_ORIGIN}${l.path}`);
  }
  assert.throws(() => urlFor('nope'), /Unknown link id/);
});

// The handoff doc listed /newsletter, which is a redirect rather than a page.
test('the newsletter link is the canonical form, not the redirect', () => {
  const nl = APPROVED_LINKS.find((l) => l.id === 'newsletter')!;
  assert.equal(nl.path, '/forms/stay-connected');
  assert.ok(!APPROVED_LINKS.some((l) => l.path === '/newsletter'));
});

test('no approved link is also a banned pattern', () => {
  for (const l of APPROVED_LINKS) {
    for (const b of BANNED_LINK_PATTERNS) {
      assert.ok(
        !urlFor(l.id).toLowerCase().includes(b.pattern.toLowerCase()),
        `${l.id} matches banned pattern ${b.id}`
      );
    }
  }
});

test('an unresolved terminology rule never reaches the cheat sheet', () => {
  const settled = settledTerminology();
  assert.ok(settled.length > 0);
  assert.ok(settled.every((t) => !t.unresolved));
  // Care advocacy vs wraparound services is Mona's call and is not made.
  assert.ok(!ids(settled).includes('care-advocacy'));
  assert.ok(ids(TERMINOLOGY).includes('care-advocacy'), 'but it is still recorded');
});

test('banned phrases carry the replacement wording', () => {
  const banned = bannedPhrases();
  const phrases = banned.map((b) => b.phrase.toLowerCase());
  for (const expected of ['transitional housing', 'clients', 'any size', 'case management']) {
    assert.ok(phrases.includes(expected), `"${expected}" is not banned`);
  }
  assert.ok(banned.every((b) => b.use.length > 0), 'a ban with no alternative is not actionable');
  // A phrase must not be banned by one rule and approved by another.
  const approved = TERMINOLOGY.map((t) => t.use.toLowerCase());
  for (const b of banned) {
    assert.ok(!approved.includes(b.phrase.toLowerCase()), `"${b.phrase}" is both banned and approved`);
  }
});

test('platform rules are coherent', () => {
  for (const p of PLATFORMS) {
    assert.ok(p.hashtags.min <= p.hashtags.max, `${p.id} hashtag range is inverted`);
    assert.ok(p.hashtags.min >= 0);
    assert.equal(platformRule(p.id), p);
  }
  assert.equal(platformRule('instagram').linkStyle, 'link-in-bio');
  assert.ok(platformRule('linkedin').signOff?.length, 'LinkedIn needs its sign-off lines');
  assert.throws(() => platformRule('tiktok' as never), /Unknown platform/);
});

// The split is the whole argument for building a linter instead of printing
// the checklist: both known failures are on the machine side.
test('the checklist splits into machine and human, and both are populated', () => {
  const machine = checklistFor('machine');
  const human = checklistFor('human');
  assert.ok(machine.length > 0 && human.length > 0);
  assert.equal(machine.length + human.length, CHECKLIST.length);
  assert.ok(
    human.length <= 8,
    'the human checklist has to stay short enough to hold in your head'
  );
  for (const id of ['hashtag-count', 'links-approved', 'linkedin-signoff']) {
    assert.ok(ids(machine).includes(id), `${id} should be automated`);
  }
  for (const id of ['permissions', 'voice', 'not-a-repeat']) {
    assert.ok(ids(human).includes(id), `${id} needs judgement`);
  }
});

test('every rhythm slot names a call to action', () => {
  assert.equal(WEEKLY_RHYTHM.length, 4);
  for (const slot of WEEKLY_RHYTHM) {
    assert.ok(slot.cta.trim().length > 0, `${slot.day} has no CTA`);
    assert.ok(slot.purpose.trim().length > 0);
  }
});

// Wrong hours send a guest to a closed door. The hours live on Sanity's
// siteSettings — NOT on the day-shelter program document, which has no hours
// field, and which is the obvious wrong place to look.
test('the Day Shelter hours cite the document that actually holds them', () => {
  const hours = factById('day-shelter-hours')!;
  assert.equal(hours.confidence, 'verified');
  assert.match(hours.source, /siteSettings/, 'hours must cite siteSettings');
  assert.ok(hours.note?.includes('program document'), 'the note must warn off the wrong document');
});

// The frontend's hardcoded fallback disagrees with the CMS by four days and
// five hours, and it is what renders if the Sanity fetch fails.
test('the stale hours fallback is recorded as retired, not quietly ignored', () => {
  const stale = factById('day-shelter-hours-fallback')!;
  assert.equal(stale.confidence, 'retired');
  assert.equal(stale.useInstead, 'day-shelter-hours');
  assert.notEqual(stale.claim, factById('day-shelter-hours')!.claim);
});

// siteSettings has BOTH a top-level contactPhone (null, unread) and
// businessContact.phone (the real one, which SiteLayout reads). Querying the
// first and concluding the phone was hardcoded is a mistake already made once.
test('the phone fact cites the field SiteLayout actually reads', () => {
  const phone = factById('day-shelter-phone')!;
  assert.match(phone.source, /businessContact\.phone/);
  assert.ok(
    phone.note?.includes('contactPhone'),
    'the note must warn off the decoy field'
  );
});

test('every hashtag belongs to a declared group', () => {
  const declared = new Set(HASHTAG_GROUPS.map((g) => g.id));
  for (const h of HASHTAGS) {
    assert.ok(declared.has(h.group), `#${h.tag} has group "${h.group}", which is not declared`);
  }
});

test('every declared group has at least one tag and real guidance', () => {
  // A group with nothing in it renders as an empty heading on the cheat sheet.
  for (const g of HASHTAG_GROUPS) {
    assert.ok(
      HASHTAGS.some((h) => h.group === g.id),
      `group "${g.id}" is declared but holds no tags`
    );
    assert.ok(g.label.length > 0, `group "${g.id}" has no label`);
    assert.ok(g.guidance.length > 20, `group "${g.id}" has no usable guidance`);
  }
});

test('generic tags stay out of the set', () => {
  // Cut 2026-12-15. Neither names a program nor carries identity, so both spend
  // the caption's tag budget competing with millions of unrelated posts.
  // Re-adding either should be a deliberate act that breaks this test first.
  for (const cut of ['Colorado', 'CommunityMatters']) {
    assert.ok(
      !HASHTAGS.some((h) => h.tag === cut),
      `#${cut} was cut from the set — re-adding it needs a reason`
    );
  }
});

test('at least one identity tag exists, since every post needs one', () => {
  assert.ok(HASHTAGS.filter((h) => h.group === 'identity').length >= 1);
});

test('the settled set fits the tightest platform budget', () => {
  // Facebook allows the fewest. Identity (1) + theme (up to 2) has to fit, or
  // the guidance on the page contradicts the per-platform rule.
  const facebook = PLATFORMS.find((p) => p.id === 'facebook')!;
  assert.ok(
    facebook.hashtags.max >= 3,
    'Facebook max is under 3, so "one identity + two theme" cannot be followed'
  );
});

// ─── Publishing to the public /links page ─────────────────────────────────

test('no internal staff note reaches the published payload', () => {
  // The notes mention slugs and a redirect nobody should lean on. This is the
  // test that matters most here: publishedLinks rebuilds each entry field by
  // field, and this asserts that it stays that way.
  const notes = APPROVED_LINKS.filter((l) => l.note).map((l) => l.note!);
  assert.ok(notes.length > 0, 'no notes to check — the test has stopped meaning anything');

  const payload = JSON.stringify(publishedLinks());
  for (const note of notes) {
    assert.ok(!payload.includes(note), 'a staff note reached the published payload');
  }
  assert.ok(!payload.includes('"note"'), 'the published payload carries a note field');
});

test('every approved link has a public label and a declared group', () => {
  const declared = new Set(LINK_GROUPS.map((g) => g.id));
  for (const l of APPROVED_LINKS) {
    assert.ok(l.publicLabel.length > 0, `${l.id} has no public label`);
    assert.ok(declared.has(l.group), `${l.id} is in undeclared group "${l.group}"`);
  }
});

test('public labels do not leak internal vocabulary', () => {
  // "program page" and "signup" describe the artifact, not the destination; a
  // visitor is looking for Golden Girls, not for a page about Golden Girls.
  for (const l of APPROVED_LINKS) {
    assert.ok(
      !/program page|signup|\bform\b/i.test(l.publicLabel),
      `${l.id} public label "${l.publicLabel}" reads like an internal label`
    );
  }
});

test('every published link is an absolute URL on the real site', () => {
  for (const g of publishedLinks()) {
    for (const l of g.links) {
      assert.ok(l.url.startsWith(`${SITE_ORIGIN}/`), `${l.id} -> ${l.url}`);
    }
  }
});

test('publishing covers every approved link exactly once', () => {
  const published = publishedLinks().flatMap((g) => g.links.map((l) => l.id));
  assert.equal(
    published.length,
    APPROVED_LINKS.length,
    'a link was dropped or duplicated by grouping'
  );
  assert.deepEqual(dupes(published), []);
  assert.deepEqual([...published].sort(), APPROVED_LINKS.map((l) => l.id).sort());
});

test('published groups come back in LINK_GROUPS order, empty ones omitted', () => {
  const order = publishedLinks().map((g) => g.group);
  const expected = LINK_GROUPS.map((g) => g.id).filter((id) =>
    APPROVED_LINKS.some((l) => l.group === id)
  );
  assert.deepEqual(order, expected);
  for (const g of publishedLinks()) {
    assert.ok(g.links.length > 0, `group ${g.group} published with no links`);
  }
});

test('the bio link is absolute and is not itself an approved link', () => {
  // /links is the page that lists the approved links. If it ever appeared in
  // APPROVED_LINKS the page would link to itself, and the caption linter would
  // start accepting it as a destination to put in a post.
  assert.equal(BIO_LINK_URL, `${SITE_ORIGIN}${BIO_LINK_PATH}`);
  assert.ok(BIO_LINK_URL.startsWith('https://'));
  assert.ok(
    !APPROVED_LINKS.some((l) => l.path === BIO_LINK_PATH),
    'the links page is listed as one of the links it lists'
  );
});

// ─── Brand ───────────────────────────────────────────────────────────────
import { BRAND_COLORS, contrastRatio, contrastFloor } from '../src/lib/socialStandards.ts';

test('brand: the card pairings measure what the handoff says', () => {
  const on = BRAND_COLORS.deep_green;
  assert.equal(contrastRatio(BRAND_COLORS.gold, on).toFixed(2), '3.09');
  assert.equal(contrastRatio(BRAND_COLORS.cream, on).toFixed(2), '6.61');
  assert.equal(contrastRatio(on, BRAND_COLORS.cream).toFixed(2), '6.61', 'order does not matter');
});

test('brand: gold on Deep Green is legal only for large text; Primary Green never', () => {
  const on = BRAND_COLORS.deep_green;
  assert.ok(contrastRatio(BRAND_COLORS.gold, on) >= contrastFloor(48));
  assert.ok(contrastRatio(BRAND_COLORS.gold, on) < contrastFloor(40));
  assert.ok(contrastRatio(BRAND_COLORS.primary_green, on) < contrastFloor(400));
});

test('brand: every colour is a #RRGGBB hex', () => {
  for (const [name, hex] of Object.entries(BRAND_COLORS)) assert.match(hex, /^#[0-9A-F]{6}$/, name);
});
