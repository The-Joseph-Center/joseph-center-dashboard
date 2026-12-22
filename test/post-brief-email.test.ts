/**
 * The email the content team gets when a story arrives. Worth pinning: the
 * subject says at a glance whether it can be posted, nothing typed by staff
 * becomes markup, and nobody is named beyond what the brief agreed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newBriefEmail, type NewBriefVars } from '../netlify/functions/_lib/post-brief-email.ts';
import { answerLines } from '../src/lib/postBriefQueue.ts';
import { folderLabel, filingPlan } from '../src/lib/postBriefDrive.ts';
import { coffeeChatHandoff, type Answers } from '../src/lib/postBrief.ts';

const QUEUE = 'https://dashboard.josephcentergj.com/story/queue';
const base: Answers = {
  kind: 'milestone', programs: ['Day Shelter'], whatHappened: 'Dee signed a lease <script>alert(1)</script> & moved in.',
  eventDate: '2026-12-18', subject: 'Guest', subjectName: 'Dee Martinez', nameDisplay: 'First name only',
  media: [{ id: 'file-aaaaaaaa1', name: 'IMG_1.JPG', mime: 'image/jpeg' }],
  recognizable: 'yes', consent: 'release', children: 'no', coffeeChat: 'no',
};

function vars(a: Answers, over: Partial<NewBriefVars> = {}): NewBriefVars {
  const plan = filingPlan(a, 42);
  return {
    id: 42, state: plan.state, title: folderLabel(a, 42), sender: 'khira@josephcentergj.com',
    postability: plan.postability, lines: answerLines(a), mediaCount: 1,
    coffeeChat: coffeeChatHandoff(a), folderUrl: 'https://drive.google.com/drive/folders/abc', queueUrl: QUEUE, ...over,
  };
}

test('the subject carries the number, the label and whether it can go out', () => {
  assert.equal(newBriefEmail(vars(base)).subject, '[Story #42] 2026-12-18 · Day Shelter · Dee · milestone — ready to post');
  assert.match(newBriefEmail(vars({ ...base, consent: 'not-asked' })).subject, /— on hold, check first$/);
  assert.match(newBriefEmail(vars(base, { state: 'failed' })).subject, /— photos not filed$/);
});

test('what staff typed is escaped, never markup', () => {
  const m = newBriefEmail(vars(base));
  assert.ok(!m.html.includes('<script>alert(1)</script>'));
  assert.ok(m.html.includes('&lt;script&gt;'));
  assert.ok(m.text.includes('<script>alert(1)</script>'), 'plain text keeps it as typed');
});

test('a brief on hold lists what needs checking', () => {
  const m = newBriefEmail(vars({ ...base, consent: 'not-asked' }));
  assert.ok(m.html.includes('Nobody has asked the people in the photos'));
  assert.ok(m.text.includes('  - Nobody has asked the people in the photos'));
});

test('a failed filing says where the photos are and what to do', () => {
  const m = newBriefEmail(vars({ ...base, consent: 'not-asked' }, { state: 'failed' }));
  assert.ok(m.text.includes('Incoming uploads') && m.text.includes('Try filing again'));
  assert.ok(!m.text.includes('Nobody has asked'), 'the filing problem comes first; consent shows in the queue');
});

test('the surname never appears in the subject or headline', () => {
  const m = newBriefEmail(vars(base));
  assert.ok(!m.subject.includes('Martinez'));
  assert.ok(!m.html.split('The brief')[0]!.includes('Martinez'));
});

test('links to the queue always, and to the folder only when there is one', () => {
  const m = newBriefEmail(vars(base));
  assert.ok(m.html.includes(QUEUE) && m.text.includes(QUEUE));
  assert.ok(m.text.includes('Photos: https://drive.google.com/drive/folders/abc'));
  const none = newBriefEmail(vars(base, { folderUrl: null, mediaCount: 0 }));
  assert.ok(!none.text.includes('Photos:'));
  assert.ok(none.text.includes('no photos'));
});

test('Coffee Chat: each follow-up reads as an instruction', () => {
  const yes = newBriefEmail(vars({ ...base, coffeeChat: 'asked-yes', coffeeChatEmail: 'dee@example.org' }));
  assert.match(yes.text, /Coffee Chat: Dee Martinez \(Guest\) said yes/);
  const noEmail = newBriefEmail(vars({ ...base, coffeeChat: 'asked-yes' }));
  assert.match(noEmail.text, /no email came with it\. Ask khira for one/);
  const ask = newBriefEmail(vars({ ...base, coffeeChat: 'can-ask' }));
  assert.match(ask.text, /khira can ask Dee Martinez/);
  assert.ok(!newBriefEmail(vars(base)).text.includes('Coffee Chat:'));
});

test('the whole brief is in the email, and Reply reaches the sender', () => {
  const m = newBriefEmail(vars(base));
  for (const l of answerLines(base)) assert.ok(m.text.includes(l.prompt), l.prompt);
  assert.ok(m.text.includes('Reply to this email to reach khira@josephcentergj.com'));
});
