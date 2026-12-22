/**
 * The post brief: what staff send in so a social post can be written later.
 *
 * ─── A brief, not a draft ───────────────────────────────────────────────
 * This asks only for what the person who was there knows and nobody else can
 * reconstruct: what happened, who was in it, what someone actually said, when,
 * and whether the people in the photos agreed to be posted. It deliberately
 * does NOT ask for a caption, hashtags, a platform or a link. Those are decided
 * when the post is built in Metricool, against `socialStandards.ts`, and a
 * submitter's draft caption is something to unwrite — usually with the short
 * link, the stale hashtag or the "link in bio" on Facebook that the standards
 * exist to stop. The test suite pins that the form never asks.
 *
 * ─── Made to be picked up by someone else ───────────────────────────────
 * A brief carries the kind of story and the date it happened, not a slot it
 * must post in. A missed Tuesday is not a dead item: it is still a Golden Girls
 * story, and whoever has the queue next week can use it. `suggestedSlots`
 * offers the weekly rhythm as a hint, never as a schedule. Who submitted it
 * comes from the verified Okta token, so the form never asks.
 *
 * ─── Consent is captured here or nowhere ────────────────────────────────
 * Many of the people in JC's photos are in vulnerable circumstances. Once a
 * photo reaches the person writing the post with no record of permission, that
 * record cannot be rebuilt. So consent has no default answer, "I haven't
 * asked" and "not sure" are honest options rather than hidden ones, and
 * `postability` reports a brief as blocked until they are resolved.
 *
 * Pure data and functions, like `socialStandards.ts`: importable from a Vue
 * page, a Netlify function, a script or a test.
 */
import { WEEKLY_RHYTHM, type RhythmSlot } from './socialStandards.ts';

// ─── Shared vocabulary with the Coffee Chat guest form ────────────────────

/**
 * The Coffee Chat guest application's "connection" options, word for word, so
 * a brief that becomes an invitation carries the same value the application
 * will ask for. The two live in different repos and cannot share code;
 * `test/post-brief.test.ts` compares them against the frontend form whenever
 * that checkout sits beside this one.
 */
export const COFFEE_CHAT_CONNECTIONS = [
  'Guest',
  'Family Member',
  'Volunteer',
  'Donor / Partner',
  'Staff / Board',
  'Community Member',
  'Other',
] as const;

/** The guest form's program list, word for word, for the same reason. */
export const COFFEE_CHAT_PROGRAMS = [
  'Family Center / Parent Advocacy',
  'Day Shelter',
  'Food Pantry / Daily Meals',
  'Integrated Financial Services',
  'Golden Girls',
  'Events & Outreach',
  'Other',
] as const;

/** Where the dashboard's existing Coffee Chat invitation tool lives. */
export const COFFEE_CHAT_INVITE_PATH = '/coffee-chat-invite' as const;

// ─── Shapes ───────────────────────────────────────────────────────────────

/** A file already stored (in the shared Drive). The form holds references, never bytes. */
export interface MediaRef {
  id: string;
  name: string;
  mime: string;
}

export type AnswerValue = string | string[] | MediaRef[];
export type Answers = Record<string, AnswerValue | undefined>;

export type QuestionKind = 'choice' | 'multi' | 'text' | 'longtext' | 'date' | 'email' | 'media';

export interface Option {
  value: string;
  label: string;
  hint?: string;
}

/** True when the earlier answer is one of `in` (for a multi: contains one of them). */
export interface ValueCondition {
  question: string;
  in: string[];
}
/** True when the earlier question has any answer at all. */
export interface AnsweredCondition {
  question: string;
  answered: true;
}
export type Condition = ValueCondition | AnsweredCondition;

export type SectionId = 'story' | 'people' | 'media' | 'coffee' | 'else';

export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'story', label: 'The story' },
  { id: 'people', label: 'The people' },
  { id: 'media', label: 'Photos and video' },
  { id: 'coffee', label: 'Coffee Chat' },
  { id: 'else', label: 'Anything else' },
];

export interface Question {
  id: string;
  section: SectionId;
  prompt: string;
  /** What to include — shown under the question. */
  help?: string;
  /** An example answer, shown greyed inside an empty box. */
  placeholder?: string;
  kind: QuestionKind;
  /** For a choice: a dropdown instead of buttons, where the list is long. */
  display?: 'dropdown';
  options?: Option[];
  /** Required whenever it is shown. A hidden question is never required. */
  required: boolean;
  /**
   * Shown when ANY group holds, a group holding when ALL its conditions do.
   * Absent means always shown. Conditions may only look backwards — at
   * questions earlier in the list — which the tests enforce, so the form
   * never asks something that depends on an answer not yet given.
   */
  showIf?: Condition[][];
}

// ─── The questions ────────────────────────────────────────────────────────

const PEOPLE_WITH_STORIES = ['Guest', 'Family Member'];
const SOMEONE = COFFEE_CHAT_CONNECTIONS.slice(); // any subject except "no one"
const MAYBE_RECOGNIZABLE = ['yes', 'not-sure'];

export const QUESTIONS: Question[] = [
  // The story
  {
    id: 'kind',
    section: 'story',
    prompt: "What's the story?",
    kind: 'choice',
    display: 'dropdown',
    required: true,
    options: [
      { value: 'milestone', label: 'Someone reached a milestone', hint: 'A job, a home, a graduation, a goal met' },
      { value: 'event', label: 'An event', hint: 'Something that happened, or something coming up' },
      { value: 'partner', label: 'A partner, sponsor or donor did something', hint: 'A gift, a drive, a team that volunteered' },
      { value: 'need', label: 'We need something', hint: 'Items, volunteers, help with a drive' },
      { value: 'everyday', label: 'An everyday moment', hint: 'What a normal day here looks like' },
      { value: 'other', label: 'Something else', hint: 'Tell us about it below' },
    ],
  },
  {
    id: 'programs',
    section: 'story',
    prompt: 'Which program is it about?',
    help: 'Pick more than one if it really is about more than one.',
    kind: 'multi',
    required: true,
    options: COFFEE_CHAT_PROGRAMS.map((p) => ({ value: p, label: p })),
  },
  {
    id: 'programsOther',
    section: 'story',
    prompt: 'Which program?',
    help: 'New programs are not on the list yet — name it the way you would to a guest.',
    kind: 'text',
    required: true,
    showIf: [[{ question: 'programs', in: ['Other'] }]],
  },
  {
    id: 'whatHappened',
    section: 'story',
    prompt: 'What happened?',
    help:
      'Who was involved, what happened, and what changed because of it. The details are what ' +
      'make a post: how long it took to get here, what it took, what it meant to them, what ' +
      'made the day different.',
    placeholder:
      'e.g. Dee has been coming to the day shelter since April. On Tuesday she signed a lease on ' +
      'her own apartment — our case manager helped her with the deposit, and she came back the ' +
      'same afternoon to tell everyone.',
    kind: 'longtext',
    required: true,
  },
  {
    id: 'numbers',
    section: 'story',
    prompt: 'Any numbers worth sharing?',
    help: 'How many people, meals, dollars or hours. Give your best figure — it gets checked before it goes out.',
    placeholder: 'e.g. 300 boxes packed, 40 volunteers, about 3 hours',
    kind: 'text',
    required: false,
  },
  {
    id: 'eventDate',
    section: 'story',
    prompt: 'When did it happen — or when is it happening?',
    kind: 'date',
    required: true,
  },

  // The people
  {
    id: 'subject',
    section: 'people',
    prompt: 'Who is it mainly about?',
    kind: 'choice',
    display: 'dropdown',
    required: true,
    options: [
      ...COFFEE_CHAT_CONNECTIONS.map((c) => ({ value: c, label: c })),
      { value: 'none', label: 'No one in particular' },
    ],
  },
  {
    id: 'subjectOther',
    section: 'people',
    prompt: 'Who are they to us?',
    placeholder: 'e.g. a city council member, a reporter, a guest speaker',
    kind: 'text',
    required: true,
    showIf: [[{ question: 'subject', in: ['Other'] }]],
  },
  {
    id: 'subjectName',
    section: 'people',
    prompt: 'Their name',
    help: "This is for us. Whether they're named in the post is the next question. For a business or group, its name.",
    placeholder: 'e.g. Dee Martinez',
    kind: 'text',
    required: true,
    showIf: [[{ question: 'subject', in: SOMEONE }]],
  },
  {
    id: 'nameDisplay',
    section: 'people',
    prompt: 'Can we use their first name in the post?',
    help:
      "We only ever use first names for people. If you haven't asked them, choose the second " +
      'one. A business or group is named in full and does not need this.',
    kind: 'choice',
    required: true,
    showIf: [[{ question: 'subject', in: SOMEONE }]],
    options: [
      { value: 'First name only', label: 'Yes, by first name' },
      { value: 'none', label: "Don't name them, or I haven't asked" },
    ],
  },
  {
    id: 'quote',
    section: 'people',
    prompt: 'Did anyone say something worth quoting?',
    help:
      'Their exact words, as close as you can remember. A real quote does more for a post ' +
      'than anything we can write.',
    placeholder: '"I haven\'t had my own key in six years."',
    kind: 'longtext',
    required: false,
  },
  {
    id: 'quoteBy',
    section: 'people',
    prompt: 'Who said it?',
    placeholder: 'e.g. Dee, the guest · Mona · a volunteer from Grace Church',
    kind: 'text',
    required: true,
    showIf: [[{ question: 'quote', answered: true }]],
  },

  // Photos and video
  {
    id: 'media',
    section: 'media',
    prompt: 'Photos or video',
    help:
      'Photos and video are what make a post. Send everything you have — the originals, straight ' +
      'from your phone at full size. Short clips are great; so is a wide shot of the room.',
    kind: 'media',
    required: false,
  },
  {
    id: 'recognizable',
    section: 'media',
    prompt: 'Could anyone be recognized in them?',
    help: 'Faces count, and so do name tags, a distinctive tattoo, or a house number.',
    kind: 'choice',
    required: true,
    showIf: [[{ question: 'media', answered: true }]],
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'not-sure', label: 'Not sure' },
    ],
  },
  {
    id: 'consent',
    section: 'media',
    prompt: 'Did everyone who can be recognized agree to be posted?',
    help:
      'Every guest signs a media release when they first come in, so for guests this is ' +
      'usually the first answer. Visitors, volunteers and partners may not have signed one.',
    kind: 'choice',
    required: true,
    showIf: [[{ question: 'recognizable', in: MAYBE_RECOGNIZABLE }]],
    options: [
      { value: 'release', label: "Yes — they've signed a media release" },
      { value: 'verbal', label: "Yes — they told me it's okay" },
      { value: 'some-not', label: "Not everyone — I'll say who" },
      { value: 'not-asked', label: "I haven't asked" },
    ],
  },
  {
    id: 'consentNote',
    section: 'media',
    prompt: "Who shouldn't be shown?",
    help: 'Describe them so they can be cropped or blurred.',
    placeholder: 'e.g. man in the red hat · second photo, on the left',
    kind: 'text',
    required: true,
    showIf: [[{ question: 'consent', in: ['some-not'] }]],
  },
  {
    id: 'children',
    section: 'media',
    prompt: 'Are any children in them?',
    kind: 'choice',
    required: true,
    showIf: [[{ question: 'recognizable', in: MAYBE_RECOGNIZABLE }]],
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
    ],
  },
  {
    id: 'childConsent',
    section: 'media',
    prompt: 'Did a parent or guardian agree?',
    kind: 'choice',
    required: true,
    showIf: [[{ question: 'children', in: ['yes'] }]],
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no', label: 'No' },
      { value: 'not-asked', label: "I haven't asked" },
    ],
  },

  // Coffee Chat — a guest with a milestone, or a sponsor or partner
  {
    id: 'coffeeChat',
    section: 'coffee',
    prompt: 'Would they be willing to talk with Mona on Coffee Chat?',
    help:
      "Coffee Chat is Mona's interview series. Only say yes if you've asked them — " +
      "it's their story to tell, and some people would rather not.",
    kind: 'choice',
    required: true,
    showIf: [
      [
        { question: 'kind', in: ['milestone'] },
        { question: 'subject', in: PEOPLE_WITH_STORIES },
      ],
      [{ question: 'subject', in: ['Donor / Partner'] }],
    ],
    options: [
      { value: 'asked-yes', label: "I asked — they'd like to" },
      { value: 'can-ask', label: "I haven't asked yet, but I can" },
      { value: 'no', label: 'Not a good fit, or they said no' },
    ],
  },
  {
    id: 'coffeeChatEmail',
    section: 'coffee',
    prompt: 'Their email, so the invitation reaches them',
    help: "If they don't use email, put a phone number in the last box and we'll call.",
    kind: 'email',
    required: false,
    showIf: [[{ question: 'coffeeChat', in: ['asked-yes'] }]],
  },

  // Anything else
  {
    id: 'avoid',
    section: 'else',
    prompt: 'Anything we must not say or show?',
    help: 'Anything that would hurt someone, break a confidence, or come too early.',
    placeholder: "e.g. don't name her employer · he doesn't want the shelter mentioned · not before Friday",
    kind: 'longtext',
    required: false,
  },
];

// ─── Logic ────────────────────────────────────────────────────────────────

export function question(id: string): Question {
  const q = QUESTIONS.find((x) => x.id === id);
  if (!q) throw new Error(`No question "${id}"`);
  return q;
}

export function isAnswered(v: AnswerValue | undefined): boolean {
  if (v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  return v.length > 0;
}

function holds(c: Condition, answers: Answers): boolean {
  const v = answers[c.question];
  if ('answered' in c) return isAnswered(v);
  if (typeof v === 'string') return c.in.includes(v);
  if (Array.isArray(v)) return (v as unknown[]).some((x) => typeof x === 'string' && c.in.includes(x));
  return false;
}

export function isShown(q: Question, answers: Answers): boolean {
  if (!q.showIf) return true;
  return q.showIf.some((group) => group.every((c) => holds(c, answers)));
}

/**
 * Drops answers to questions that are no longer shown.
 *
 * Someone who picks "a milestone", answers the Coffee Chat question, then
 * changes the story to "an event" must not leave a Coffee Chat answer behind
 * for the queue to act on. One pass in question order is enough, because
 * conditions only look backwards: by the time a question is judged, every
 * answer it depends on has already been judged.
 */
export function pruneHidden(answers: Answers): Answers {
  const kept: Answers = {};
  for (const q of QUESTIONS) {
    if (isShown(q, kept) && answers[q.id] !== undefined) kept[q.id] = answers[q.id];
  }
  return kept;
}

export function visibleQuestions(answers: Answers): Question[] {
  const kept = pruneHidden(answers);
  return QUESTIONS.filter((q) => isShown(q, kept));
}

/** Ids of the questions now shown, required, and unanswered — in form order. */
export function missingAnswers(answers: Answers): string[] {
  const kept = pruneHidden(answers);
  return visibleQuestions(kept)
    .filter((q) => q.required && !isAnswered(kept[q.id]))
    .map((q) => q.id);
}

// ─── Can this be posted? ──────────────────────────────────────────────────

export type PostStatus = 'clear' | 'needs-care' | 'blocked';

export interface Postability {
  status: PostStatus;
  /** Plain sentences for whoever picks the brief up. */
  reasons: string[];
}

/**
 * Whether the photos in a brief can go out as they are.
 *
 * `blocked` is not a judgement on the submission — it is what stops a photo of
 * someone who never agreed from being posted because the person writing the
 * post assumed somebody else had asked.
 */
export function postability(raw: Answers): Postability {
  const a = pruneHidden(raw);
  const blocked: string[] = [];
  const care: string[] = [];

  if (a.recognizable === 'not-sure') {
    blocked.push('Someone needs to look at the photos and decide whether anyone can be recognized.');
  }
  if (isShown(question('consent'), a)) {
    if (!isAnswered(a.consent)) blocked.push('Permission to post the people in the photos has not been recorded.');
    if (a.consent === 'not-asked') blocked.push('Nobody has asked the people in the photos whether they can be posted.');
    if (a.consent === 'some-not') {
      care.push(`Crop or blur before posting: ${typeof a.consentNote === 'string' && a.consentNote.trim() ? a.consentNote.trim() : '(no description given)'}`);
    }
    if (a.consent === 'verbal' && typeof a.subject === 'string' && PEOPLE_WITH_STORIES.includes(a.subject)) {
      // Every guest signs a release at intake, so this is a quick check, not a hunt.
      care.push('A guest gave permission out loud. Guests sign a media release at intake — worth a quick check theirs is on file.');
    }
  }
  if (a.children === 'yes' && a.childConsent !== 'yes') {
    blocked.push(
      a.childConsent === 'no'
        ? 'A parent or guardian said no for a child in the photos. Crop them out or use other photos.'
        : 'A child is in the photos and no parent or guardian has agreed.'
    );
  }
  if (isAnswered(a.avoid)) care.push('Read the "must not say or show" note before writing.');

  return {
    status: blocked.length ? 'blocked' : care.length ? 'needs-care' : 'clear',
    reasons: [...blocked, ...care],
  };
}

// ─── Coffee Chat handoff ──────────────────────────────────────────────────

export type CoffeeChatHandoff =
  | { status: 'invite'; name: string; email: string; connection: string; invitePath: string }
  | { status: 'needs-contact'; name: string; connection: string }
  | { status: 'ask-first'; name: string; connection: string };

/**
 * What the queue should offer for Coffee Chat, if anything.
 *
 * Never sends: the dashboard's invitation tool already previews the real email
 * and records who sent it, so this only builds the link that opens it filled
 * in. `null` means there is nothing to do — not shown, or a "no".
 */
export function coffeeChatHandoff(raw: Answers): CoffeeChatHandoff | null {
  const a = pruneHidden(raw);
  const name = typeof a.subjectName === 'string' ? a.subjectName.trim() : '';
  const connection = typeof a.subject === 'string' ? a.subject : '';
  if (!name || !connection) return null;

  if (a.coffeeChat === 'can-ask') return { status: 'ask-first', name, connection };
  if (a.coffeeChat !== 'asked-yes') return null;

  const email = typeof a.coffeeChatEmail === 'string' ? a.coffeeChatEmail.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 'needs-contact', name, connection };

  const q = new URLSearchParams({ name, email });
  return { status: 'invite', name, email, connection, invitePath: `${COFFEE_CHAT_INVITE_PATH}?${q}` };
}

// ─── A hint at the weekly rhythm ──────────────────────────────────────────

/**
 * Which of the weekly rhythm's slots this brief would suit. A hint for the
 * person building posts, in rhythm order — never a schedule, so a brief that
 * misses its day is still usable the next week.
 */
export function suggestedSlots(raw: Answers): RhythmSlot['day'][] {
  const a = pruneHidden(raw);
  const days = new Set<RhythmSlot['day']>();
  const programs = Array.isArray(a.programs) ? (a.programs as string[]) : [];
  const media = Array.isArray(a.media) ? (a.media as MediaRef[]) : [];

  if (media.some((m) => typeof m?.mime === 'string' && m.mime.startsWith('video/'))) days.add('Mon');
  if (programs.includes('Golden Girls')) days.add('Tue');
  if (a.kind === 'need') days.add('Sat');
  else days.add('Wed');

  return WEEKLY_RHYTHM.map((s) => s.day).filter((d) => days.has(d));
}

// ─── Checking a submission ────────────────────────────────────────────────

/** Longest answer accepted, by kind. Generous; these stop abuse, not people. */
export const LIMITS = { text: 200, longtext: 4000, email: 200, media: 30 } as const;

export interface AnswerProblem {
  id: string;
  message: string;
}

export interface CheckedAnswers {
  ok: boolean;
  /** Only known questions, only shown ones, trimmed. Safe to store. */
  answers: Answers;
  problems: AnswerProblem[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function asMediaRef(x: unknown): MediaRef | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== 'string' || !/^[\w-]{10,200}$/.test(o.id)) return null;
  const name = typeof o.name === 'string' ? o.name.slice(0, 200) : '';
  const mime = typeof o.mime === 'string' ? o.mime.slice(0, 100) : '';
  return { id: o.id, name, mime };
}

/**
 * Judges a submission as the server must: nothing from the browser is
 * trusted. Unknown keys are dropped, every value is checked against its
 * question's kind and options, answers to questions that are not shown are
 * removed, and every required question that is shown must be answered.
 *
 * The same function the page could use to explain itself, so the two can
 * never disagree about what is acceptable.
 */
export function checkAnswers(input: unknown): CheckedAnswers {
  const problems: AnswerProblem[] = [];
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const clean: Answers = {};

  for (const q of QUESTIONS) {
    const v = raw[q.id];
    if (v === undefined || v === null || v === '') continue;
    const offered = new Set((q.options ?? []).map((o) => o.value));

    switch (q.kind) {
      case 'choice':
        if (typeof v === 'string' && offered.has(v)) clean[q.id] = v;
        else problems.push({ id: q.id, message: 'That is not one of the choices.' });
        break;
      case 'multi':
        if (Array.isArray(v) && v.every((x) => typeof x === 'string' && offered.has(x))) {
          const unique = [...new Set(v as string[])];
          if (unique.length) clean[q.id] = unique;
        } else problems.push({ id: q.id, message: 'One of those is not a choice.' });
        break;
      case 'text':
      case 'longtext':
      case 'email': {
        if (typeof v !== 'string') { problems.push({ id: q.id, message: 'Expected text.' }); break; }
        const t = v.trim();
        const max = LIMITS[q.kind];
        if (t.length > max) problems.push({ id: q.id, message: `Please keep this under ${max} characters.` });
        else if (t) clean[q.id] = t;
        break;
      }
      case 'date':
        if (typeof v === 'string' && isRealDate(v)) clean[q.id] = v;
        else problems.push({ id: q.id, message: 'That is not a date.' });
        break;
      case 'media': {
        if (!Array.isArray(v)) { problems.push({ id: q.id, message: 'Expected a list of files.' }); break; }
        if (v.length > LIMITS.media) { problems.push({ id: q.id, message: `Up to ${LIMITS.media} files, please.` }); break; }
        const refs = v.map(asMediaRef);
        if (refs.some((r) => r === null)) { problems.push({ id: q.id, message: 'One of the files is not recognised.' }); break; }
        const seen = new Set<string>();
        const unique = (refs as MediaRef[]).filter((r) => !seen.has(r.id) && seen.add(r.id));
        if (unique.length) clean[q.id] = unique;
        break;
      }
    }
  }

  const answers = pruneHidden(clean);
  for (const id of missingAnswers(answers)) {
    problems.push({ id, message: 'This one is needed.' });
  }
  return { ok: problems.length === 0, answers, problems };
}
