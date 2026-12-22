/**
 * The post brief question set.
 *
 * Each test pins a decision, not an implementation detail: the form never asks
 * for a caption, consent is never defaulted, a hidden answer is never acted on,
 * and the Coffee Chat vocabulary matches the guest application word for word.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  QUESTIONS, SECTIONS, COFFEE_CHAT_CONNECTIONS, COFFEE_CHAT_PROGRAMS,
  question, isShown, pruneHidden, visibleQuestions, missingAnswers,
  postability, coffeeChatHandoff, suggestedSlots,
  type Answers, type MediaRef,
} from '../src/lib/postBrief.ts';
import { WEEKLY_RHYTHM } from '../src/lib/socialStandards.ts';

const photo: MediaRef = { id: 'f1', name: 'IMG_0001.jpg', mime: 'image/jpeg' };
const clip: MediaRef = { id: 'f2', name: 'IMG_0002.mov', mime: 'video/quicktime' };

/** A complete, minimal brief: an event, nobody in particular, no photos. */
const event: Answers = {
  kind: 'event',
  programs: ['Food Pantry / Daily Meals'],
  whatHappened: 'Volunteers from a local church packed 300 holiday boxes.',
  eventDate: '2026-12-19',
  subject: 'none',
};

/** A guest who found housing, with a photo. */
const housed: Answers = {
  kind: 'milestone',
  programs: ['Day Shelter'],
  whatHappened: 'After eight months at the day shelter, Dee signed a lease.',
  eventDate: '2026-12-18',
  subject: 'Guest',
  subjectName: 'Dee',
  nameDisplay: 'First name only',
  media: [photo],
  recognizable: 'yes',
  consent: 'release',
  children: 'no',
};

// ─── The shape of the form ────────────────────────────────────────────────

test('question ids are unique, and so are the options within each question', () => {
  const ids = QUESTIONS.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const q of QUESTIONS) {
    const values = (q.options ?? []).map((o) => o.value);
    assert.equal(new Set(values).size, values.length, `duplicate option in ${q.id}`);
  }
});

test('choice questions have options and nothing else does', () => {
  for (const q of QUESTIONS) {
    const needs = q.kind === 'choice' || q.kind === 'multi';
    assert.equal(Boolean(q.options?.length), needs, q.id);
  }
});

test('every question sits in a declared section, and the sections come in form order', () => {
  const order = SECTIONS.map((s) => s.id);
  let last = 0;
  for (const q of QUESTIONS) {
    const at = order.indexOf(q.section);
    assert.ok(at >= 0, `${q.id} is in an undeclared section`);
    assert.ok(at >= last, `${q.id} jumps back to an earlier section`);
    last = at;
  }
});

test('conditions only look backwards, at values the earlier question really offers', () => {
  QUESTIONS.forEach((q, i) => {
    for (const group of q.showIf ?? []) {
      for (const c of group) {
        const at = QUESTIONS.findIndex((x) => x.id === c.question);
        assert.ok(at >= 0, `${q.id} depends on unknown "${c.question}"`);
        assert.ok(at < i, `${q.id} depends on "${c.question}", which comes after it`);
        if ('in' in c) {
          const offered = new Set((QUESTIONS[at]!.options ?? []).map((o) => o.value));
          for (const v of c.in) assert.ok(offered.has(v), `${q.id}: "${c.question}" never offers "${v}"`);
        }
      }
    }
  });
});

test('the form never asks for the post itself', () => {
  // The brief is the irreplaceable part; the post is built in Metricool against
  // the standards. A caption, hashtag, platform or link field invites exactly
  // what the standards exist to stop.
  const forbidden = /caption|hashtag|platform|instagram|facebook|linkedin|metricool|\burl\b|\blink\b/i;
  for (const q of QUESTIONS) {
    assert.ok(!forbidden.test(q.id), `id "${q.id}"`);
    assert.ok(!forbidden.test(q.prompt), `prompt "${q.prompt}"`);
  }
});

test('a simple brief stays short', () => {
  // "As concise as possible": an event with no one in particular and no photos
  // shows nine questions, four of them optional. Growing past that should be a
  // decision, not drift.
  assert.ok(visibleQuestions(event).length <= 9, `${visibleQuestions(event).length} questions`);
  assert.deepEqual(missingAnswers(event), []);
});

test('an empty brief is missing exactly the always-required questions', () => {
  assert.deepEqual(missingAnswers({}), ['kind', 'programs', 'whatHappened', 'eventDate', 'subject']);
});

test('the long choices are dropdowns, and each "Other" asks what it is', () => {
  assert.equal(question('kind').display, 'dropdown');
  assert.equal(question('subject').display, 'dropdown');
  const shown = (a: Answers, id: string) => visibleQuestions(a).some((q) => q.id === id);
  assert.equal(shown({ ...event, programs: ['Other'] }, 'programsOther'), true);
  assert.equal(shown(event, 'programsOther'), false);
  assert.equal(shown({ ...event, subject: 'Other' }, 'subjectOther'), true);
  assert.equal(shown(event, 'subjectOther'), false);
  // Unticking "Other" drops what was typed for it.
  assert.equal(pruneHidden({ ...event, programsOther: 'Winter coats' }).programsOther, undefined);
});

test('people are only ever named by first name', () => {
  const values = question('nameDisplay').options!.map((o) => o.value);
  assert.deepEqual(values, ['First name only', 'none']);
});

test('every free-text question shows an example or guidance', () => {
  for (const q of QUESTIONS.filter((x) => x.kind === 'text' || x.kind === 'longtext')) {
    assert.ok(q.placeholder || q.help, `${q.id} gives no guidance`);
  }
});

// ─── Consent ──────────────────────────────────────────────────────────────

test('consent questions are required whenever shown, and none has a "yes" pre-chosen', () => {
  for (const id of ['recognizable', 'consent', 'children', 'childConsent', 'nameDisplay']) {
    const q = question(id);
    assert.equal(q.required, true, id);
    assert.ok(!('default' in q), `${id} has a default`);
  }
});

test('"I haven\'t asked" is always an honest option, never a hidden one', () => {
  assert.ok(question('consent').options!.some((o) => o.value === 'not-asked'));
  assert.ok(question('childConsent').options!.some((o) => o.value === 'not-asked'));
  assert.ok(question('recognizable').options!.some((o) => o.value === 'not-sure'));
  // There is no way to name someone without saying they agreed.
  assert.ok(question('nameDisplay').options!.some((o) => o.value === 'none' && /haven't asked/.test(o.label)));
});

test('no photos means nothing to consent to', () => {
  assert.deepEqual(postability(event), { status: 'clear', reasons: [] });
  assert.ok(!visibleQuestions(event).some((q) => q.id === 'consent'));
});

test('photos with no one recognizable are clear', () => {
  assert.equal(postability({ ...event, media: [photo], recognizable: 'no' }).status, 'clear');
});

test('a signed release is clear', () => {
  assert.equal(postability(housed).status, 'clear');
});

test('"not sure", "haven\'t asked" and an unanswered consent all block', () => {
  assert.equal(postability({ ...housed, recognizable: 'not-sure' }).status, 'blocked');
  assert.equal(postability({ ...housed, consent: 'not-asked' }).status, 'blocked');
  assert.equal(postability({ ...housed, consent: undefined }).status, 'blocked');
});

test('a child in the photos blocks until a parent or guardian agrees', () => {
  assert.equal(postability({ ...housed, children: 'yes' }).status, 'blocked');
  assert.equal(postability({ ...housed, children: 'yes', childConsent: 'not-asked' }).status, 'blocked');
  const no = postability({ ...housed, children: 'yes', childConsent: 'no' });
  assert.equal(no.status, 'blocked');
  assert.match(no.reasons.join(' '), /said no/);
  assert.equal(postability({ ...housed, children: 'yes', childConsent: 'yes' }).status, 'clear');
});

test('"not everyone" needs care and carries who to crop', () => {
  const p = postability({ ...housed, consent: 'some-not', consentNote: 'man in the red hat' });
  assert.equal(p.status, 'needs-care');
  assert.match(p.reasons.join(' '), /red hat/);
});

test('a guest\'s spoken permission needs a release checked; a volunteer\'s does not', () => {
  assert.equal(postability({ ...housed, consent: 'verbal' }).status, 'needs-care');
  assert.equal(postability({ ...housed, subject: 'Volunteer', consent: 'verbal' }).status, 'clear');
});

test('a "must not say" note is always surfaced', () => {
  assert.equal(postability({ ...event, avoid: "Don't name the church." }).status, 'needs-care');
});

// ─── Hidden answers are never acted on ────────────────────────────────────

test('changing the story drops a Coffee Chat answer that no longer applies', () => {
  const changed: Answers = { ...housed, coffeeChat: 'asked-yes', coffeeChatEmail: 'dee@example.com', kind: 'event' };
  assert.equal(pruneHidden(changed).coffeeChat, undefined);
  assert.equal(coffeeChatHandoff(changed), null);
});

test('removing the photos drops every consent answer that hung off them', () => {
  const kept = pruneHidden({ ...housed, consent: 'some-not', consentNote: 'red hat', media: [] });
  for (const id of ['recognizable', 'consent', 'consentNote', 'children', 'childConsent']) {
    assert.equal(kept[id], undefined, id);
  }
});

// ─── Coffee Chat ──────────────────────────────────────────────────────────

const asks = (a: Answers) => isShown(question('coffeeChat'), pruneHidden(a));

test('Coffee Chat is asked about a guest or family with a milestone, and about a sponsor or partner', () => {
  assert.equal(asks(housed), true);
  assert.equal(asks({ ...housed, subject: 'Family Member' }), true);
  assert.equal(asks({ ...event, subject: 'Donor / Partner', subjectName: 'Alpine Bank' }), true);
});

test('Coffee Chat is not asked about a guest at an event, a volunteer\'s milestone, or no one', () => {
  assert.equal(asks({ ...housed, kind: 'event' }), false);
  assert.equal(asks({ ...housed, subject: 'Volunteer' }), false);
  assert.equal(asks(event), false);
});

test('"they\'d like to" with an email opens the existing invitation tool filled in', () => {
  const h = coffeeChatHandoff({ ...housed, coffeeChat: 'asked-yes', coffeeChatEmail: 'dee@example.com' });
  assert.equal(h?.status, 'invite');
  if (h?.status !== 'invite') return;
  assert.equal(h.connection, 'Guest');
  const url = new URL(h.invitePath, 'https://dashboard.example');
  assert.equal(url.pathname, '/coffee-chat-invite');
  assert.equal(url.searchParams.get('name'), 'Dee');
  assert.equal(url.searchParams.get('email'), 'dee@example.com');
});

test('"they\'d like to" without a usable email asks for contact, never guesses', () => {
  assert.equal(coffeeChatHandoff({ ...housed, coffeeChat: 'asked-yes' })?.status, 'needs-contact');
  assert.equal(coffeeChatHandoff({ ...housed, coffeeChat: 'asked-yes', coffeeChatEmail: '970-555-0100' })?.status, 'needs-contact');
});

test('"I can ask" becomes a reminder; "no" becomes nothing', () => {
  assert.equal(coffeeChatHandoff({ ...housed, coffeeChat: 'can-ask' })?.status, 'ask-first');
  assert.equal(coffeeChatHandoff({ ...housed, coffeeChat: 'no' }), null);
});

test('the connection and program lists match the Coffee Chat guest form word for word', { skip: !existsSync(join(import.meta.dirname, '..', '..', 'frontend')) }, () => {
  // The repos cannot share code. When the frontend checkout sits beside this
  // one, read the real form so the two cannot drift apart unnoticed.
  const vue = readFileSync(
    join(import.meta.dirname, '..', '..', 'frontend', 'src', 'pages', 'FormsCoffeeChatGuest.vue'),
    'utf8'
  );
  const list = (name: string) => {
    const m = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`).exec(vue);
    assert.ok(m, `${name} not found in the guest form`);
    return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]);
  };
  assert.deepEqual([...COFFEE_CHAT_CONNECTIONS], list('connectionOptions'));
  assert.deepEqual([...COFFEE_CHAT_PROGRAMS], list('programs'));
  // The naming choices a brief can carry are the guest form's own values.
  assert.ok(vue.includes('value="First name only"'));
});

// ─── The rhythm hint ──────────────────────────────────────────────────────

test('suggested slots are real rhythm days, in rhythm order', () => {
  const days = WEEKLY_RHYTHM.map((s) => s.day);
  const s = suggestedSlots({ ...housed, programs: ['Golden Girls'], media: [clip] });
  assert.deepEqual(s, ['Mon', 'Tue', 'Wed']);
  for (const d of s) assert.ok(days.includes(d));
});

test('a need suits the giving slot, not the awareness one', () => {
  assert.deepEqual(suggestedSlots({ ...event, kind: 'need' }), ['Sat']);
});
