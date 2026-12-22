/**
 * The post brief queue: what can be done to a brief, by whom, and when.
 *
 * ─── The point ──────────────────────────────────────────────────────────
 * Posts get built by whoever is in that day. So the queue has to tell the
 * next person three things without asking anyone: which briefs are waiting,
 * which of them may be posted, and what the last person did. Hence:
 *
 *   • every state has a folder in the shared drive, so Metricool — which only
 *     sees Drive — shows the same status the dashboard does
 *   • nothing leaves "On hold" without a note saying what was checked, and a
 *     brief on hold can never be marked posted directly
 *   • a claim says who is working on a brief but locks nothing; anyone can
 *     take it over, and the log records that they did
 *   • every action is logged, with its note
 *
 * Pure: no Drive, no database. The Netlify function applies what this decides.
 */
import {
  coffeeChatHandoff, isAnswered, postability, pruneHidden, visibleQuestions,
  type Answers, type MediaRef, type PostStatus,
} from './postBrief.ts';

export type QueueState = 'filing' | 'ready' | 'hold' | 'posted' | 'unused' | 'failed';

export const STATE_LABELS: Record<QueueState, string> = {
  filing: 'Being filed',
  ready: 'Ready to post',
  hold: 'On hold — check first',
  posted: 'Posted',
  unused: 'Not used',
  failed: 'Filing failed',
};

/** States with a folder of their own in the shared drive. */
export type FolderState = 'ready' | 'hold' | 'posted' | 'unused';
export const FOLDER_STATES: readonly FolderState[] = ['ready', 'hold', 'posted', 'unused'];
export const isFolderState = (s: string): s is FolderState => (FOLDER_STATES as readonly string[]).includes(s);

/** Waiting on someone: the "To do" list. */
export const OPEN_STATES: readonly QueueState[] = ['failed', 'filing', 'hold', 'ready'];

/** A brief still "being filed" after this long, the filing step died. */
export const STUCK_AFTER_SECONDS = 10 * 60;

/** A ready brief this old is worth a look before it goes stale. */
export const STALE_AFTER_DAYS = 14;

export const NOTE_MAX = 1000;

export type CoffeeChatStatus = 'invited' | 'not-now';

export type ActionId =
  | 'claim' | 'release'
  | 'clear' | 'hold' | 'posted' | 'unused' | 'reopen' | 'refile'
  | 'note'
  | 'coffee-invited' | 'coffee-not-now';

export interface ActionSpec {
  id: ActionId;
  label: string;
  /** Asked when a note is wanted. */
  notePrompt?: string;
  noteRequired: boolean;
}

export const ACTIONS: Record<ActionId, ActionSpec> = {
  claim: { id: 'claim', label: "I'm on this", noteRequired: false },
  release: { id: 'release', label: 'Let it go', noteRequired: false },
  clear: {
    id: 'clear', label: 'Cleared — ready to post', noteRequired: true,
    notePrompt: 'What did you check? (e.g. "Release on file for Dee", "Cropped the child out")',
  },
  hold: {
    id: 'hold', label: 'Put on hold', noteRequired: true,
    notePrompt: 'What needs checking before this can go out?',
  },
  posted: {
    id: 'posted', label: 'Mark posted', noteRequired: false,
    notePrompt: 'Where and when, if useful (optional)',
  },
  unused: {
    id: 'unused', label: 'Not using it', noteRequired: true,
    notePrompt: 'Why not? (so nobody picks it up again by mistake)',
  },
  reopen: { id: 'reopen', label: 'Back to the queue', noteRequired: false, notePrompt: 'Why (optional)' },
  refile: { id: 'refile', label: 'Try filing again', noteRequired: false },
  note: { id: 'note', label: 'Add a note', noteRequired: true, notePrompt: 'Note for whoever picks this up next' },
  'coffee-invited': { id: 'coffee-invited', label: 'Invitation sent', noteRequired: false },
  'coffee-not-now': {
    id: 'coffee-not-now', label: 'Not inviting now', noteRequired: true,
    notePrompt: 'Why not, for now?',
  },
};

export interface BriefFacts {
  state: QueueState;
  answers: Answers;
  claimedBy: string | null;
  coffeeChat: CoffeeChatStatus | null;
  /** Seconds since the brief was last changed (or sent, if never). */
  idleSeconds: number;
  /** Someone has cleared it from hold before. */
  everCleared: boolean;
}

export type Decision =
  | { ok: true; to: QueueState | null; claim: 'set' | 'clear' | 'keep'; coffeeChat?: CoffeeChatStatus }
  | { ok: false; reason: string };

/** Where a brief goes when it comes back: ready only if it is clear, or a person cleared it. */
export function reopenState(status: PostStatus, everCleared: boolean): 'ready' | 'hold' {
  return status === 'clear' || everCleared ? 'ready' : 'hold';
}

export function isStuck(f: Pick<BriefFacts, 'state' | 'idleSeconds'>): boolean {
  return f.state === 'filing' && f.idleSeconds >= STUCK_AFTER_SECONDS;
}

/**
 * Whether `action` may be applied, and what it changes. Takes the note too,
 * because some actions mean nothing without one.
 */
export function decide(action: string, f: BriefFacts, note: string): Decision {
  const spec = (ACTIONS as Record<string, ActionSpec | undefined>)[action];
  if (!spec) return { ok: false, reason: 'Unknown action.' };
  const text = note.trim();
  if (spec.noteRequired && !text) return { ok: false, reason: 'This needs a note.' };
  if (text.length > NOTE_MAX) return { ok: false, reason: `Notes are limited to ${NOTE_MAX} characters.` };

  const open = OPEN_STATES.includes(f.state);
  const no = (reason: string): Decision => ({ ok: false, reason });

  switch (spec.id) {
    case 'claim':
      return open ? { ok: true, to: null, claim: 'set' } : no('Only briefs still in the queue can be claimed.');
    case 'release':
      return f.claimedBy ? { ok: true, to: null, claim: 'clear' } : no('Nobody has claimed this brief.');
    case 'clear':
      return f.state === 'hold' ? { ok: true, to: 'ready', claim: 'keep' } : no('Only a brief on hold can be cleared.');
    case 'hold':
      return f.state === 'ready' ? { ok: true, to: 'hold', claim: 'keep' } : no('Only a ready brief can be put on hold.');
    case 'posted':
      if (f.state === 'hold') return no('This brief is on hold. Clear it first, saying what you checked.');
      return f.state === 'ready' ? { ok: true, to: 'posted', claim: 'clear' } : no('Only a ready brief can be marked posted.');
    case 'unused':
      return ['ready', 'hold', 'failed'].includes(f.state)
        ? { ok: true, to: 'unused', claim: 'clear' }
        : no('Only a brief still in the queue can be set aside.');
    case 'reopen':
      return f.state === 'posted' || f.state === 'unused'
        ? { ok: true, to: reopenState(postability(f.answers).status, f.everCleared), claim: 'keep' }
        : no('Only a posted or set-aside brief can come back.');
    case 'refile':
      return f.state === 'failed' || isStuck(f)
        ? { ok: true, to: reopenState(postability(f.answers).status, f.everCleared), claim: 'keep' }
        : no('Only a brief whose filing failed can be filed again.');
    case 'note':
      return { ok: true, to: null, claim: 'keep' };
    case 'coffee-invited':
    case 'coffee-not-now': {
      if (!coffeeChatHandoff(f.answers)) return no('This brief has no Coffee Chat follow-up.');
      if (f.coffeeChat) return no('The Coffee Chat follow-up is already recorded.');
      return { ok: true, to: null, claim: 'keep', coffeeChat: spec.id === 'coffee-invited' ? 'invited' : 'not-now' };
    }
  }
}

/** What the queue offers on a brief, in the order the buttons appear. */
export function availableActions(f: BriefFacts, me: string): ActionId[] {
  const order: ActionId[] = ['refile', 'clear', 'posted', 'hold', 'claim', 'release', 'unused', 'reopen',
    'coffee-invited', 'coffee-not-now', 'note'];
  return order.filter((a) => {
    if (a === 'claim' && f.claimedBy === me) return false;
    if (a === 'release' && f.claimedBy !== me) return false;
    return decide(a, f, 'x').ok;
  });
}

// ─── Reading a brief ──────────────────────────────────────────────────────

export interface AnswerLine { id: string; prompt: string; value: string }

/** The brief's answers as the person building the post reads them: shown questions only, labels not codes. */
export function answerLines(raw: Answers): AnswerLine[] {
  const a = pruneHidden(raw);
  const out: AnswerLine[] = [];
  for (const q of visibleQuestions(a)) {
    const v = a[q.id];
    if (!isAnswered(v)) continue;
    const label = (x: string) => q.options?.find((o) => o.value === x)?.label ?? x;
    let value: string;
    if (q.kind === 'media') {
      const n = (v as MediaRef[]).length;
      value = `${n} file${n === 1 ? '' : 's'}`;
    } else if (Array.isArray(v)) {
      value = (v as string[]).map(label).join(', ');
    } else {
      value = label(String(v));
    }
    out.push({ id: q.id, prompt: q.prompt, value });
  }
  return out;
}

// ─── Drive agreeing with the queue ────────────────────────────────────────

export type FolderCheck =
  | { status: 'ok' }
  | { status: 'none' }
  | { status: 'missing' }
  | { status: 'elsewhere'; in: FolderState };

/**
 * Whether the brief's folder is where its state says. People can drag
 * folders around in Drive or trash them; the queue says so rather than
 * quietly trusting either side.
 *
 * `where` maps each folder found in the status folders to the one it is in.
 */
export function checkFolder(state: QueueState, folderId: string | null, where: Map<string, FolderState>): FolderCheck {
  if (!folderId) return { status: 'none' };
  const found = where.get(folderId);
  if (!found) return { status: 'missing' };
  if (isFolderState(state) && found !== state) return { status: 'elsewhere', in: found };
  return { status: 'ok' };
}

// ─── Order ────────────────────────────────────────────────────────────────

export interface Sortable { id: number; state: QueueState; eventDate: string | null }

const RANK: Record<QueueState, number> = { failed: 0, filing: 1, hold: 2, ready: 3, posted: 4, unused: 5 };

/**
 * Problems first, then what needs a check, then what is ready — each oldest
 * event first, so nothing sinks to the bottom while newer stories jump it.
 * Undated briefs sort by number among the dated ones' end.
 */
export function sortQueue<T extends Sortable>(rows: T[]): T[] {
  return rows.slice().sort((x, y) =>
    RANK[x.state] - RANK[y.state]
    || (x.eventDate ?? '9999').localeCompare(y.eventDate ?? '9999')
    || x.id - y.id
  );
}

/** Whole days between an event date (YYYY-MM-DD) and today, or null if undated. */
export function daysSince(eventDate: string | null, today: Date): number | null {
  if (!eventDate || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) return null;
  const [y, m, d] = eventDate.split('-').map(Number) as [number, number, number];
  const then = Date.UTC(y, m - 1, d);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((now - then) / 86_400_000);
}

// ─── Into the photo library ───────────────────────────────────────────────

/**
 * Whether a brief's photos may be copied into the "use any time" library.
 *
 * Only once the brief is cleared to post — ready or posted, and either clear
 * from the start or cleared by a person with a note. Never with children in
 * them: a guardian agreed to one post, not to a year of reuse. The person
 * copying still confirms the people in them can be posted again.
 */
export function libraryEligible(f: Pick<BriefFacts, 'state' | 'answers' | 'everCleared'>): { ok: true } | { ok: false; reason: string } {
  const a = pruneHidden(f.answers);
  const media = Array.isArray(a.media) ? (a.media as MediaRef[]) : [];
  if (!media.length) return { ok: false, reason: 'This brief has no photos.' };
  if (f.state !== 'ready' && f.state !== 'posted') return { ok: false, reason: 'Only a brief cleared to post can add to the library.' };
  if (postability(a).status !== 'clear' && !f.everCleared) return { ok: false, reason: 'Clear this brief first, saying what you checked.' };
  if (a.children === 'yes') return { ok: false, reason: 'Photos with children stay out of the library — their guardian agreed to one post.' };
  return { ok: true };
}
