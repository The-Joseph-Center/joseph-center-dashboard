<script setup lang="ts">
import { ref, computed, onMounted, watch } from 'vue';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import CampaignEmail from '@/components/newsletter/CampaignEmail.vue';
import { assembleTranscript, describeFile, isCaptionExport } from '@/lib/transcript';
import { apiFetch } from '@/lib/api';
// The one composer, shared with the functions that build the email. Section 3
// was being assembled separately here, which is how the copy-out and the sent
// version came to differ.
import { composeSection3, GREETING, partnersForMonth, quarterOf } from '../../netlify/functions/_lib/newsletter';

// The monthly newsletter, built in one place.
//
// Sections 4 and the closing are templates, not something written fresh each
// month — the process document says the pattern is established and not to
// deviate, and a block regenerated monthly drifts. Only the guest story and the
// program spotlight are written each time. Everything else is data entry.
//
// AWeber is deliberately untouched. Applying the monthly tag is what sends the
// newsletter to every active subscriber; this page tells you exactly what to
// set and leaves the sending to a person.

interface Issue {
  severity: 'must' | 'should'; where: string; problem: string; fix: string;
  /** Stable handle, so a dismissal silences this item and not next month's. */
  id: string;
  /** False where the tool does not offer a dismissal — see `lockedReason`. */
  overridable: boolean;
}
/** A review item set aside, with the reason and who gave it. */
interface Dismissed extends Issue { reason: string; by?: string; at?: number }
/** What is stored: the verdict, not the issue it was given on. */
interface Override { id: string; reason: string; label?: string; by?: string; at?: number }
interface Version {
  id: string; label: string; tag: string; excludes: string[];
  subject: string; signature: string; section4: string; closing: string;
}
interface Draft {
  month: string; monthName: string; guestName: string; guestFrame: string; program: string;
  aweberTag: string; section1: string; section2: string;
  stats: Record<string, string>; videos: { title: string; url: string; kind?: string }[];
  partners: { name: string; url: string }[]; previewText: string; status: string;
  sentAt: number | null; updatedBy: string | null; updatedAt: number;
}

/**
 * Which tool this page is showing.
 *
 * The monthly newsletter and a one-off campaign email are different enough to
 * be different tools — a campaign email has no guest, no program, no stats and
 * no videos — and similar enough that they belong behind one door: both are
 * email to the same list, built from the same components, pasted into the same
 * AWeber. Keeping them on one page is what stops the second one being built
 * from a copy of the first one's styles.
 */
const tool = ref<'newsletter' | 'campaign'>('newsletter');

const months = ref<{
  month: string; monthName: string; status: string; guest: string | null; program: string | null;
  aweberTag: string | null; previewText: string | null; sentAt: number | null; updatedAt: number; updatedBy: string | null;
}[]>([]);
const month = ref('');
const draft = ref<Draft | null>(null);
const issues = ref<Issue[]>([]);
/**
 * Review items the writer has judged wrong.
 *
 * Every check in this tool is a string test standing in for a judgement, and
 * November's draft found three that were simply wrong about a correct draft —
 * a partner's phone number read as a leak, the last four digits of it read as
 * an unsourced statistic, and a closing line that had been adapted for the
 * program read as missing. Two of those are fixed properly; this is for the
 * next one. A check that cannot be told it is wrong gets ignored wholesale,
 * and then the checks that are right get ignored with it.
 *
 * `overrides` is what is saved. `dismissed` is what the server made of it, so
 * the list on screen is the server's own reading and not a hopeful copy.
 */
const overrides = ref<Override[]>([]);
const dismissed = ref<Dismissed[]>([]);
/** Dismissals that match nothing any more, because the copy has since changed. */
const staleOverrides = ref<Override[]>([]);
/** The issue whose reason box is open, and what has been typed into it. */
const dismissing = ref('');
const dismissReason = ref('');
const versions = ref<Version[]>([]);
const plan = ref<{ tag: string; waitDays: number; endOfMonth: string } | null>(null);
const partnerHistory = ref<{ name: string; url: string; months: string[]; lastUsed: string }[]>([]);
const history = ref<{ month: string; monthName: string; guest: string | null; program: string | null }[]>([]);
const carriedPartners = ref(false);
const pullingVideos = ref(false);

// ── Section 1 from a transcript ──
const transcriptOpen = ref(false);
const transcript = ref('');
const drafting = ref(false);
const draftQuotes = ref<string[]>([]);
const draftGaps = ref<{ question: string; answer: string; dropped: boolean }[]>([]);
const appendedBridge = ref(false);

// What the writer brings that the transcript cannot — what to focus on, what
// to leave alone. Kept between redrafts so it keeps applying.
const notes = ref('');
/**
 * Names that must not reach print, whatever the transcript says.
 *
 * A minor, someone who did not consent, a third party in a court matter.
 * Nothing can infer this — October's draft named a guest's child because
 * nobody had anywhere to say not to.
 */
const withholdNames = ref('');
const withholdList = computed(() =>
  withholdNames.value.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean));
/**
 * Proper names that are not people.
 *
 * The first-names-only check reads a capitalised word after a name it knows as
 * a surname. That is right for "Dana Whitfield" and wrong for "Seventh Day
 * Adventist Church", and until there was a field for it the only way past a
 * correct church name was to ignore a must-fix. Anything here is blanked out
 * before the check runs.
 */
const notPeople = ref('');
const notPeopleList = computed(() =>
  notPeople.value.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean));
/** This month's episode. Section 1 ends with a button to it. */
const coffeeChatUrl = ref('');
const instruction = ref('');
// The reading pass: who is in the story and what happened in what order,
// as plain lines the writer corrects before a word of prose is written.
const reading = ref(false);
const factsOpen = ref(false);
const factPeople = ref('');
const factTimeline = ref('');
const factPrograms = ref('');
const factUncertain = ref<string[]>([]);
const factSheet = computed(() => [
  factPeople.value.trim() && `Who is in this story:\n${factPeople.value.trim()}`,
  factTimeline.value.trim() && `What happened, in order:\n${factTimeline.value.trim()}`,
  factPrograms.value.trim() && `Programs:\n${factPrograms.value.trim()}`,
].filter(Boolean).join('\n\n'));
const hasDrafted = ref(false);
// Every draft, so a redraft that goes the wrong way is one click back.
const draftHistory = ref<{ label: string; text: string; which: 'section1' | 'section2'; at: string }[]>([]);

// Caption exports come one file per microphone; the filename names the
// speaker, so they can be dropped in as they are and stitched back together.
const transcriptFiles = ref<{ name: string; speaker: string; bonus: boolean }[]>([]);
const dragging = ref(false);

/**
 * Files that were handed over and not read.
 *
 * The filter used to drop anything that was not .txt/.srt/.vtt and return
 * without a word, so dragging in the wrong export looked identical to dragging
 * in nothing — and the panel then said "drop the transcript files in", which is
 * what had just been done.
 */
const transcriptSkipped = ref<string[]>([]);

const READABLE = /\.(txt|srt|vtt)$/i;

async function loadTranscriptFiles(list: FileList | null | undefined) {
  const all = Array.from(list ?? []);
  const picked = all.filter((f) => READABLE.test(f.name));
  transcriptSkipped.value = all.filter((f) => !READABLE.test(f.name)).map((f) => f.name);
  if (!picked.length) return;
  const files = await Promise.all(picked.map(async (f) => ({ name: f.name, text: await f.text() })));
  const captions = files.filter((f) => isCaptionExport(f.text));
  const plain = files.filter((f) => !isCaptionExport(f.text));
  transcript.value = [captions.length ? assembleTranscript(captions) : '', ...plain.map((f) => f.text.trim())]
    .filter(Boolean).join('\n\n');
  transcriptFiles.value = files.map((f) => ({ name: f.name, ...describeFile(f.name) }));
}

/**
 * Where a quotation sits in the transcript, with the turns either side of it.
 * A quotation that cannot be found is the one worth seeing: it means the
 * wording drifted, and the writer needs to know before it goes out.
 */
const flatten = (t: string) => t.toLowerCase().replace(/[\u2018\u2019\u201c\u201d]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim();

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const around = (turns: string[], i: number) => turns.slice(Math.max(0, i - 1), i + 2).join('\n\n');

function quoteContext(quote: string): { found: boolean; text: string; note: string } {
  const turns = transcript.value.split(/\n\n+/);
  const needle = flatten(quote);
  if (!needle) return { found: false, text: '', note: '' };
  const exact = turns.findIndex((t) => flatten(t).includes(needle));
  if (exact !== -1) return { found: true, text: around(turns, exact), note: '' };

  /*
   * A quote that matches except for one missing word is almost always a name:
   * first names only is the rule, so the draft trims the surname the recording
   * still has. Reporting that as "not found in the transcript" sends the writer
   * looking for a drift that is not there.
   */
  const words = needle.split(' ');
  for (let gap = 1; gap < words.length; gap++) {
    const re = new RegExp(`${words.slice(0, gap).map(escapeRe).join(' ')} (\\S+) ${words.slice(gap).map(escapeRe).join(' ')}`);
    for (let i = 0; i < turns.length; i++) {
      const dropped = re.exec(flatten(turns[i]!))?.[1];
      if (!dropped) continue;
      // Capitalised where it is actually written, so it reads as a name rather
      // than a word the writer happened to cut.
      const asWritten = new RegExp(`\\b${escapeRe(dropped)}\\b`, 'i').exec(turns[i]!)?.[0] ?? '';
      const note = /^[A-Z]/.test(asWritten) ? '(name trimmed to first name)' : '(one word differs from the recording)';
      return { found: true, text: around(turns, i), note };
    }
  }
  return { found: false, text: '', note: '' };
}

const openQuote = ref(-1);

// ── Section 2 from the program and what the writer knows ──
const spotlightOpen = ref(false);
const spotlightNotes = ref('');
const spotlightInstruction = ref('');
const spotlightGaps = ref<{ question: string; answer: string; dropped: boolean }[]>([]);
const spotlightDrafting = ref(false);
const spotlightDrafted = ref(false);

async function draftSection2(redraft = false) {
  if (!draft.value) return;
  spotlightDrafting.value = true; error.value = '';
  const answered = spotlightGaps.value.filter((g) => g.answer.trim() && !g.dropped);
  try {
    const res = await apiFetch('/.netlify/functions/newsletter-draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'section2', program: draft.value.program, monthName: draft.value.monthName,
        notes: spotlightNotes.value,
        ...(redraft ? {
          previousDraft: draft.value.section2,
          instruction: spotlightInstruction.value,
          answers: answered.map((g) => ({ question: g.question, answer: g.answer })),
        } : {}),
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    if (!redraft && draft.value.section2.trim() && !window.confirm('Replace what is already in Section 2?')) return;
    keepVersion(redraft ? 'before this redraft' : 'before drafting', 'section2');
    draft.value.section2 = d.draft;
    spotlightGaps.value = (d.gaps ?? []).map((q: string) => ({ question: q, answer: '', dropped: false }));
    spotlightInstruction.value = '';
    spotlightDrafted.value = true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not draft the spotlight.';
  } finally {
    spotlightDrafting.value = false;
  }
}

function keepVersion(label: string, which: 'section1' | 'section2' = 'section1') {
  const text = (which === 'section2' ? draft.value?.section2 : draft.value?.section1)?.trim();
  if (!text) return;
  if (draftHistory.value.find((v) => v.which === which)?.text === text) return;
  const named = `${which === 'section2' ? 'Section 2' : 'Section 1'} — ${label}`;
  draftHistory.value.unshift({ label: named, text, which, at: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) });
  draftHistory.value = draftHistory.value.slice(0, 12);
}

function restoreVersion(v: { text: string; which: 'section1' | 'section2' }) {
  if (!draft.value) return;
  keepVersion('before restoring', v.which);
  if (v.which === 'section2') draft.value.section2 = v.text;
  else draft.value.section1 = v.text;
}

async function readTranscript() {
  if (!draft.value) return;
  reading.value = true; error.value = '';
  try {
    const res = await apiFetch('/.netlify/functions/newsletter-draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'facts', transcript: transcript.value, notes: notes.value,
        withholdNames: withholdList.value,
        guestName: draft.value.guestName, monthName: draft.value.monthName,
        frame: draft.value.guestFrame, program: draft.value.program,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    factPeople.value = (d.people ?? []).join('\n');
    factTimeline.value = (d.timeline ?? []).join('\n');
    factPrograms.value = (d.programs ?? []).join('\n');
    factUncertain.value = d.uncertain ?? [];
    factsOpen.value = true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not read the transcript.';
  } finally {
    reading.value = false;
  }
}

/**
 * First pass and every redraft after it. A redraft sends back the section as
 * it stands — hand edits included — so the writer's own wording survives
 * rather than being replaced by a fresh start.
 */
async function draftSection1(redraft = false) {
  if (!draft.value) return;
  drafting.value = true; error.value = '';
  const answered = draftGaps.value.filter((g) => g.answer.trim() && !g.dropped);
  try {
    const res = await apiFetch('/.netlify/functions/newsletter-draft', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transcript: transcript.value, guestName: draft.value.guestName,
        monthName: draft.value.monthName, frame: draft.value.guestFrame, program: draft.value.program,
        notes: notes.value, facts: factSheet.value, withholdNames: withholdList.value,
        ...(redraft ? {
          previousDraft: draft.value.section1,
          instruction: instruction.value,
          answers: answered.map((g) => ({ question: g.question, answer: g.answer })),
        } : {}),
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    if (!redraft && draft.value.section1.trim() && !window.confirm('Replace what is already in Section 1?')) return;
    keepVersion(redraft ? 'before this redraft' : 'before drafting');
    draftQuotes.value = []; draftGaps.value = [];
    draft.value.section1 = d.draft;
    draftQuotes.value = d.quotes ?? [];
    draftGaps.value = (d.gaps ?? []).map((q: string) => ({ question: q, answer: '', dropped: false }));
    appendedBridge.value = !!d.appendedBridgeLine;
    instruction.value = '';
    hasDrafted.value = true;
    transcriptOpen.value = false;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not draft from the transcript.';
  } finally {
    drafting.value = false;
  }
}

// ── Stats from the shared sheet ──
// Shows where each number came from rather than just filling the boxes: a
// silently wrong figure in a sent newsletter is not correctable.
interface SheetMatch { label: string; row: number; value: string; sourceLabel: string }
const sheetOpen = ref(false);
const sheetTabs = ref<string[]>([]);
const sheetTab = ref('');
const sheetRows = ref<{ index: number; label: string; value: string }[]>([]);
const sheetMatches = ref<SheetMatch[]>([]);
const sheetError = ref('');
const readingSheet = ref(false);

async function openSheet() {
  sheetOpen.value = !sheetOpen.value;
  if (!sheetOpen.value || sheetTabs.value.length) return;
  await readSheet();
}

/**
 * The stats a month starts with. A saved month whose stats were emptied has no
 * labels to match against, and the panel then asked the sheet for nothing and
 * showed nothing — a resolved tab with an empty space under it.
 */
/**
 * Why a drafting button is unavailable.
 *
 * A greyed-out button with no reason beside it is a dead end: the page knows
 * exactly what is missing and said nothing, so the only way to find out was to
 * read the source. Each of these names the next thing to do instead.
 */
const transcriptBlocker = computed(() => {
  // Named for the field as it is labelled on screen, and for the section it
  // sits in: it is in "This month", a long way above this panel, so "above"
  // alone sent people looking in the wrong place.
  if (!draft.value?.guestName?.trim()) {
    return 'Set “Guest or partner (first name)”, in “This month” near the top of the page.';
  }
  const chars = transcript.value.trim().length;
  if (!chars) {
    // Files listed and nothing to show for them is its own failure, and the
    // old message denied that anything had been dropped at all.
    return transcriptFiles.value.length
      ? 'Those files loaded, but no captions could be read out of them. Check they are the caption export rather than an edit list, or paste the transcript into the box above.'
      : 'Drop the transcript files in, or paste a transcript, first.';
  }
  if (chars < 400) {
    return `The transcript is ${chars} characters long and needs at least 400 — this looks like part of one.`;
  }
  return '';
});

const spotlightBlocker = computed(() =>
  draft.value?.program?.trim()
    ? ''
    : 'Set “Section 2 program or theme”, in “This month” near the top of the page.'
);

/**
 * What to ask the sheet for when a month has no figures yet.
 *
 * These become the labels of whatever is applied, so they are the labels the
 * document fixes — not the slot names the tool used to seed ("Program
 * spotlight stat", "IFS financial stability"), which went into the email as
 * written and then blocked the send. The program-specific figure is named by
 * the row it comes from, through "Add as a stat" below.
 */
const statsVersion = ref(0);

const DEFAULT_STAT_LABELS = [
  'Meals served', 'Individuals welcomed through our doors', 'Families served',
  'People served through IFS',
];

async function readSheet() {
  if (!draft.value) return;
  readingSheet.value = true; sheetError.value = '';
  try {
    const keys = Object.keys(draft.value.stats);
    const labels = (keys.length ? keys : DEFAULT_STAT_LABELS).join('|');
    const params = new URLSearchParams({ month: month.value, labels });
    if (sheetTab.value) params.set('tab', sheetTab.value);
    const res = await apiFetch(`/.netlify/functions/sheets-stats?${params}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { sheetError.value = d.error || String(res.status); sheetTabs.value = d.tabs ?? []; return; }
    sheetTabs.value = d.tabs ?? [];
    // The first read asks the server to resolve the month to a tab. When it
    // cannot — a tab named in a way it does not recognise — fall back to the
    // first tab and read AGAIN with it, rather than showing the numbers of a
    // tab nobody selected, or, as it did, no numbers at all.
    if (!sheetTab.value && sheetTabs.value.length) {
      sheetTab.value = d.tab || sheetTabs.value[0]!;
      if (sheetTab.value !== d.tab) return readSheet();
    }
    sheetMatches.value = d.matches ?? [];
    sheetRows.value = d.rows ?? [];

    sheetError.value = d.error ?? '';
  } catch (e) {
    sheetError.value = e instanceof Error ? e.message : 'Could not read the sheet.';
  } finally {
    readingSheet.value = false;
  }
}

function pickRow(m: SheetMatch, index: number) {
  const row = sheetRows.value.find((r) => r.index === index);
  if (!row) return;
  m.row = index; m.value = row.value; m.sourceLabel = row.label;
}

/**
 * Rename a figure.
 *
 * The labels print in the email exactly as they are stored, and until now they
 * were print-only on this page: the tool seeded two of them with slot names,
 * the review blocked the send over them, and the fix it asked for was not
 * available anywhere. Renaming rebuilds the record in place so the card keeps
 * its order; statsVersion re-keys the rows when an edit is rejected, so the
 * input goes back to showing the label that is actually stored.
 */
function renameStat(from: string, to: string) {
  if (!draft.value) return;
  const name = to.trim();
  const stats = draft.value.stats;
  if (name === from) return;
  // An emptied label with no figure behind it is a row being abandoned.
  if (!name && !String(stats[from] ?? '').trim()) return removeStat(from);
  if (!name || name in stats) { statsVersion.value++; return; }
  draft.value.stats = Object.fromEntries(
    Object.entries(stats).map(([k, v]) => (k === from ? [name, v] : [k, v])),
  );
}

function removeStat(label: string) {
  if (!draft.value) return;
  const rest = { ...draft.value.stats };
  delete rest[label];
  draft.value.stats = rest;
}

/** A blank row to name and fill — the program figure, usually. */
function addStatRow() {
  if (!draft.value || '' in draft.value.stats) return;
  draft.value.stats = { ...draft.value.stats, '': '' };
}

/**
 * A row the tool had no field for — a new metric, or a month that counts
 * something different.
 *
 * Two separate things made this button look dead.
 *
 * A sheet row carries its department ("Front Desk › Families served") and the
 * email prints a label exactly as stored, so the department was dropped. That
 * made the key collide with the figure the month was seeded with — "Families
 * served" is already there — and the spread overwrote it in place. The list
 * never grew, so the click looked like nothing, while a figure further down
 * quietly changed to a different number. Two departments counting the same
 * thing collapsed into one row the same way.
 *
 * And the figures sit below this panel, which is long enough that a new row at
 * the end is off screen — so even an add that worked showed nothing.
 *
 * Now a taken name keeps its department instead of standing on the existing
 * row, and the click says which label it landed on.
 */
const statAdded = ref<{ index: number; label: string; replaced: boolean } | null>(null);
let statAddedTimer: ReturnType<typeof setTimeout> | undefined;

function addStat(label: string, value: string, index: number) {
  if (!draft.value) return;
  const parts = label.split('›').map((s) => s.trim()).filter(Boolean);
  const bare = parts[parts.length - 1] || label.trim();
  const stats = draft.value.stats;

  // Keep the department only when the plain name is taken — "Families served"
  // reads better in an email than "Front Desk — Families served", and the label
  // is editable in the row below either way.
  let name = bare;
  if (name in stats && parts.length > 1) name = parts.join(' — ');

  // Still taken means this row has already been added: say "Updated" rather
  // than claiming an add that puts no new row on screen.
  const replaced = name in stats;
  draft.value.stats = { ...stats, [name]: value };

  statAdded.value = { index, label: name, replaced };
  clearTimeout(statAddedTimer);
  statAddedTimer = setTimeout(() => { statAdded.value = null; }, 8000);
}

function applySheet() {
  if (!draft.value) return;
  for (const m of sheetMatches.value) {
    if (m.value) draft.value.stats[m.label] = m.value;
  }
  sheetOpen.value = false;
}

// ── Sending, via AWeber ──
// Two steps with a deliberate gap. The check reads only; applying the tag is
// the send, and the server refuses it while the review has anything
// outstanding — the disabled button here is a courtesy, not the control.
interface SendState {
  ready: boolean; status?: string; tag?: string;
  missingScopes?: string[]; error?: string;
  totals?: { subscribers: number; active: number; alreadyTagged: number; toTag: number };
  blocking?: Issue[];
  issues?: Issue[];
  dismissed?: Dismissed[];
  /** How many of the set-aside items would otherwise be blocking the send. */
  dismissedMusts?: number;
  plan?: { tag: string; waitDays: number; endOfMonth: string };
  partiallyTagged?: boolean;
  audience?: {
    active: number;
    perTier: Record<string, number>;
    untagged: string[];
    overlapping: { email: string; tags: string[] }[];
  };
}
const sendOpen = ref(false);
const sendState = ref<SendState | null>(null);
const checking = ref(false);
const sending = ref(false);
const confirmTag = ref('');
const automationsUpdated = ref(false);
const sendResult = ref<{ added: number; already: number; failed: number; failedEmails: string[]; markedSent: boolean } | null>(null);
/** How far through the list the tagging has got, while it is running. */
const sendProgress = ref<{ tagged: number; active: number } | null>(null);
/**
 * Seconds left of a rate-limit wait.
 *
 * Counted down out loud. AWeber allows 120 requests a minute and then stops
 * answering for sixty seconds, so a send of 243 subscribers has to sit out two
 * or three of these — and a button that goes quiet for a minute with no
 * explanation looks exactly like one that has hung.
 */
const sendWaiting = ref(0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A visible countdown rather than one long silence. */
async function waitOut(ms: number) {
  sendWaiting.value = Math.ceil(ms / 1000);
  while (sendWaiting.value > 0) {
    await sleep(1000);
    sendWaiting.value--;
  }
}

/**
 * What to say when a request fails without saying why.
 *
 * A gateway timeout answers with an HTML error page, so `res.json()` gives
 * nothing and the page used to print the bare number: October's send showed
 * "504" and nothing else, with no hint that 76 subscribers had been tagged and
 * the rest had not.
 */
function failureMessage(status: number, error?: string): string {
  if (error) return error;
  if (status === 502 || status === 504) {
    return `AWeber did not answer in time (${status}). Nothing is lost — anyone already tagged is skipped — so check the counts and run it again.`;
  }
  return `The request failed (${status}).`;
}

async function checkSend() {
  checking.value = true; sendResult.value = null; error.value = '';
  try {
    // The review runs server-side against the saved row, so checking an
    // unsaved page would report on the version before the last edit.
    if (!(await saveFirst())) throw new Error('Could not save first, so nothing was checked.');
    const res = await apiFetch(`/.netlify/functions/newsletter-aweber?month=${month.value}`);
    const d = await res.json().catch(() => ({}));
    sendState.value = res.ok ? d : { ready: false, error: failureMessage(res.status, d.error) };
    // The Review block above was built when the page loaded, so after a save
    // it can be out of date with the review that actually blocks the send.
    // The check returns its own list — take it, so the two cannot disagree.
    if (res.ok && Array.isArray(d.issues)) issues.value = d.issues;
    if (res.ok && Array.isArray(d.dismissed)) dismissed.value = d.dismissed;
    sendOpen.value = true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not reach AWeber.';
  } finally {
    checking.value = false;
  }
}

async function applyTag() {
  if (!sendState.value?.tag) return;
  if (!window.confirm(`This applies "${sendState.value.tag}" to every active subscriber, which is what triggers the send. There is no undo. Continue?`)) return;
  sending.value = true; error.value = ''; sendProgress.value = null;
  try {
    if (!(await saveFirst())) throw new Error('Could not save first, so nothing was sent.');

    /**
     * One pass is not the whole send.
     *
     * The function is stopped at ten seconds, which is not long enough to PATCH
     * the whole list one subscriber at a time, so it tags what it can and says
     * what is left. This keeps asking until it says it is done. Each pass skips
     * anyone who already has the tag, so no automation fires twice and a pass
     * that fails costs nothing but the time.
     */
    let added = 0, already = 0, failedEmails: string[] = [], markedSent = false;
    // Gateway failures, which get a little patience and then stop the run.
    let stumbles = 0;
    for (let pass = 0; ; pass++) {
      const res = await apiFetch('/.netlify/functions/newsletter-aweber', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ month: month.value, confirm: confirmTag.value, automationsUpdated: automationsUpdated.value }),
      });
      const d = await res.json().catch(() => ({}));

      if (!res.ok) {
        // A rate limit is an instruction, not a refusal: wait it out and pick
        // up where it stopped.
        if (res.status === 429) {
          await waitOut(d.retryAfterMs ?? 60_000);
          continue;
        }
        /**
         * A gateway failure, which is worth one patient retry.
         *
         * 502 is what Netlify returns when the function itself threw, and the
         * honest answer is that we cannot tell a transient AWeber problem from
         * a real one from out here. Retrying twice with a wait costs a couple
         * of minutes; giving up costs a half-tagged list.
         */
        if ((res.status === 502 || res.status === 504) && stumbles < 2) {
          stumbles++;
          await waitOut(60_000);
          continue;
        }
        // A refusal carries the reasons; show them rather than only the count.
        if (sendState.value && Array.isArray(d.blocking)) {
          sendState.value = { ...sendState.value, ready: false, blocking: d.blocking };
          if (Array.isArray(d.issues)) issues.value = d.issues;
        }
        throw new Error(failureMessage(res.status, d.error));
      }

      added += d.added ?? 0;
      // Who held the tag before any of this started, which only the first pass
      // can say — by the second, the first pass's work is "already tagged".
      if (pass === 0) already = d.already ?? 0;
      // The last pass's failures are the real ones: every pass retries whoever
      // is still untagged, so an earlier failure gets another go.
      failedEmails = d.failedEmails ?? [];
      markedSent = !!d.markedSent;
      sendProgress.value = { tagged: d.tagged ?? 0, active: d.active ?? 0 };

      if (d.done) break;

      // Rate limited before it could tag anyone. Not progress, but not a
      // problem either — the wait is the whole fix.
      if (d.stoppedBy === 'throttled' && !d.added) {
        await waitOut(d.retryAfterMs ?? 60_000);
        continue;
      }
      // A pass that spent its time or its quota and still tagged nobody will
      // not do better next time, and looping on it would hammer AWeber.
      if (!d.added) {
        throw new Error(`Stopped with ${d.remaining} subscribers still untagged — the last pass tagged nobody. ${d.failed ? `Failed: ${failedEmails.join(', ')}` : 'Check AWeber, then run it again.'}`);
      }
      if (pass > 60) throw new Error(`Gave up after ${pass} passes with ${d.remaining} still untagged. Run it again — anyone already tagged is skipped.`);

      // AWeber's quota is per minute, and a pass spends most of one. Coming
      // straight back would earn a 403 and a sixty-second lockout, which is
      // what stopped October's send at 175 of 243.
      await waitOut(d.retryAfterMs ?? 60_000);
    }

    sendResult.value = { added, already, failed: failedEmails.length, failedEmails, markedSent };
    await load();
    await checkSend();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not apply the tag.';
  } finally {
    sending.value = false;
    sendProgress.value = null;
    sendWaiting.value = 0;
  }
}

// ── Email HTML ──
const htmlVersions = ref<Record<string, string>>({});
// The same email section by section, for pasting one block at a time into
// AWeber's editor as rich text.
const htmlSections = ref<Record<string, Record<string, string>>>({});
const buildingHtml = ref(false);
const showHtml = ref(false);

const SECTION_LABELS: { key: string; label: string }[] = [
  { key: 'section1', label: 'Section 1' },
  { key: 'section2', label: 'Section 2' },
  { key: 'section3', label: 'Section 3' },
  { key: 'section4', label: 'Section 4' },
  { key: 'closing', label: 'Closing' },
];

async function buildHtml() {
  if (!draft.value) return;
  buildingHtml.value = true; error.value = '';
  try {
    const res = await apiFetch('/.netlify/functions/admin-newsletter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // The workbench carries the episode link, and without it the Section 1
      // button cannot be built.
      body: JSON.stringify({ ...draft.value, month: month.value, action: 'html', workbench: workbench.value }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    htmlVersions.value = Object.fromEntries(d.versions.map((v: { id: string; html: string }) => [v.id, v.html]));
    htmlSections.value = Object.fromEntries(
      d.versions.map((v: { id: string; sections?: Record<string, string> }) => [v.id, v.sections ?? {}]));
    showHtml.value = true;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not build the HTML.';
  } finally {
    buildingHtml.value = false;
  }
}
const section3Header = ref('');
const bridge = ref('');
const loading = ref(true);
const saving = ref(false);
const error = ref('');
const saved = ref(false);
// Unsaved work, and the timer that puts it away by itself.
const dirty = ref(false);
let autosave: ReturnType<typeof setTimeout> | undefined;
const openVersion = ref<string>('community-friend');

// The preview lines already used, most recent first, so a month can reuse the
// one that fits rather than inventing a new sentence every time.
const pastPreviews = computed(() => {
  const seen = new Set<string>();
  return months.value
    .filter((m) => m.month !== month.value && (m.previewText ?? '').trim())
    .map((m) => ({ month: m.month, text: (m.previewText ?? '').trim() }))
    .filter((p) => (seen.has(p.text) ? false : seen.add(p.text)))
    .slice(0, 4);
});

/**
 * The month before this one, from the index.
 *
 * Both the guest and the program are rotation decisions, and the reason to see
 * last month's while typing is to not repeat it. "What has already run" below
 * holds every month, but it is collapsed and sorted by recency rather than
 * answering the one question asked at this point — what did we just do?
 *
 * Derived from the month being edited, not from "the previous row", because the
 * index can have gaps: a month nobody drafted would otherwise make the month
 * before it look like last month.
 */
const lastMonth = computed(() => {
  const [y, m] = (month.value || '').split('-').map(Number);
  if (!y || !m) return null;
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return months.value.find((x) => x.month === prev) ?? null;
});

const musts = computed(() => issues.value.filter((i) => i.severity === 'must'));
const shoulds = computed(() => issues.value.filter((i) => i.severity === 'should'));
const dismissedMusts = computed(() => dismissed.value.filter((i) => i.severity === 'must').length);

/**
 * Why a particular check is not offering a dismissal.
 *
 * Said out loud rather than leaving the button off without explanation —
 * "there is no way past this one" is the kind of thing that reads as a bug.
 */
function lockedReason(where: string): string {
  if (where === 'AWeber') {
    return 'This one cannot be set aside. A tag that has been used before does not send twice — it sends to nobody, because a subscriber can only enter an automation once — and a tag with no year in it fires again next year. Neither is a judgement call.';
  }
  if (where === 'Names to withhold') {
    return 'This one cannot be set aside. You put that name on the withhold list yourself; if it may stay after all, take it off the list, where the next person can see it was reconsidered.';
  }
  return '';
}

function startDismiss(i: Issue) {
  dismissing.value = i.id;
  dismissReason.value = '';
}

/**
 * Set one review item aside.
 *
 * Moved across on screen at once and saved with the month, so the Review panel
 * and the server's refusal to tag the list are reading the same decision. The
 * reason is required: a silenced check with no note beside it is indistinguishable
 * from a check that never ran, and the next person to open this month has no
 * way to tell which.
 */
function confirmDismiss(i: Issue) {
  const reason = dismissReason.value.trim();
  if (reason.length < 5) return;
  overrides.value = [
    ...overrides.value.filter((o) => o.id !== i.id),
    { id: i.id, reason, label: `${i.where} — ${i.problem}` },
  ];
  // `by` and `at` are the server's to set from the signed-in session, so they
  // are absent until the next load rather than guessed at here.
  dismissed.value = [...dismissed.value, { ...i, reason }];
  issues.value = issues.value.filter((x) => x.id !== i.id);
  dismissing.value = '';
  dismissReason.value = '';
}

/** Put a set-aside item back in the review. */
function restore(d: Dismissed) {
  overrides.value = overrides.value.filter((o) => o.id !== d.id);
  staleOverrides.value = staleOverrides.value.filter((o) => o.id !== d.id);
  dismissed.value = dismissed.value.filter((x) => x.id !== d.id);
  const { reason: _reason, by: _by, at: _at, ...issue } = d;
  issues.value = [...issues.value, issue];
}

/** Drop the dismissals that no longer match anything the review found. */
function clearStale() {
  const gone = new Set(staleOverrides.value.map((o) => o.id));
  overrides.value = overrides.value.filter((o) => !gone.has(o.id));
  staleOverrides.value = [];
}

/** Unix seconds as a plain date. */
function when(seconds: number) {
  return new Date(seconds * 1000).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function loadIndex() {
  const res = await apiFetch('/.netlify/functions/admin-newsletter');
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
  months.value = (await res.json()).months;
}

async function load() {
  loading.value = true; error.value = '';
  try {
    const res = await apiFetch(`/.netlify/functions/admin-newsletter?month=${month.value}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
    const d = await res.json();
    draft.value = d.draft; issues.value = d.issues; versions.value = d.versions;
    dismissed.value = d.dismissed ?? []; staleOverrides.value = d.staleOverrides ?? [];
    dismissing.value = ''; dismissReason.value = '';
    plan.value = d.plan; section3Header.value = d.section3Header; bridge.value = d.bridgeLine;
    partnerHistory.value = d.partners ?? []; history.value = d.history ?? [];
    carriedPartners.value = !!d.carriedPartners;
    applyWorkbench(d.draft?.workbench);
    dirty.value = false;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load the newsletter.';
  } finally {
    loading.value = false;
  }
}

onMounted(async () => {
  try { await loadIndex(); } catch { /* the month view still works */ }
  month.value = months.value[0]?.status === 'draft' ? months.value[0].month : thisMonth();
  await load();
});
watch(month, async (v, old) => {
  if (!old || v === old) return;
  // Put the month being left away before loading the next one.
  clearTimeout(autosave);
  if (dirty.value) { try { await save(old); } catch { /* the error is already on screen */ } }
  await load();
});


/**
 * The materials the draft was built from. Saved with the newsletter so a
 * half-finished month can be put down and picked up — the transcript above all,
 * which is four files and a stitch-together to reproduce.
 */
const workbench = computed(() => ({
  transcript: transcript.value,
  transcriptFiles: transcriptFiles.value,
  notes: notes.value,
  withholdNames: withholdList.value,
  notPeople: notPeopleList.value,
  coffeeChatUrl: coffeeChatUrl.value.trim(),
  facts: { people: factPeople.value, timeline: factTimeline.value, programs: factPrograms.value, uncertain: factUncertain.value },
  factsOpen: factsOpen.value,
  spotlightNotes: spotlightNotes.value,
  overrides: overrides.value,
}));

function applyWorkbench(w: Record<string, unknown> | undefined) {
  const wb = (w ?? {}) as {
    transcript?: string; notes?: string; spotlightNotes?: string; factsOpen?: boolean;
    withholdNames?: string[]; notPeople?: string[]; coffeeChatUrl?: string;
    transcriptFiles?: { name: string; speaker: string; bonus: boolean }[];
    facts?: { people?: string; timeline?: string; programs?: string; uncertain?: string[] };
    overrides?: Override[];
  };
  // The dismissals themselves, so a save carries them back unchanged. What the
  // review made of them arrives separately, in `dismissed`.
  overrides.value = wb.overrides ?? [];
  transcript.value = wb.transcript ?? '';
  transcriptFiles.value = wb.transcriptFiles ?? [];
  notes.value = wb.notes ?? '';
  withholdNames.value = (wb.withholdNames ?? []).join(', ');
  notPeople.value = (wb.notPeople ?? []).join(', ');
  coffeeChatUrl.value = wb.coffeeChatUrl ?? '';
  spotlightNotes.value = wb.spotlightNotes ?? '';
  factPeople.value = wb.facts?.people ?? '';
  factTimeline.value = wb.facts?.timeline ?? '';
  factPrograms.value = wb.facts?.programs ?? '';
  factUncertain.value = wb.facts?.uncertain ?? [];
  factsOpen.value = !!wb.factsOpen && !!(wb.facts?.people || wb.facts?.timeline);
  // A redraft needs a draft behind it; those are per-sitting and start empty.
  draftQuotes.value = []; draftGaps.value = []; spotlightGaps.value = [];
  hasDrafted.value = false; spotlightDrafted.value = false; draftHistory.value = [];
}

/**
 * The month is passed in rather than read at the last moment: an autosave that
 * fires just after the month picker moves would otherwise write this month's
 * work into next month's row.
 */
async function save(target = month.value) {
  if (!draft.value) return;
  saving.value = true; error.value = ''; saved.value = false;
  try {
    const res = await apiFetch('/.netlify/functions/admin-newsletter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...draft.value, month: target, workbench: workbench.value }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
    saved.value = true;
    dirty.value = false;
    await loadIndex();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not save.';
  } finally {
    saving.value = false;
  }
}

/**
 * A newsletter is built over several sittings, and the work that hurts to lose
 * is the transcript and the fact sheet rather than the prose. So every change
 * marks the page dirty and saves itself a few seconds later, with the Save
 * button still there for anyone who would rather press it.
 */
watch([draft, workbench], () => {
  if (loading.value || !draft.value) return;
  dirty.value = true;
  const target = month.value;
  clearTimeout(autosave);
  autosave = setTimeout(() => {
    if (dirty.value && !saving.value && month.value === target) save(target);
  }, 4000);
}, { deep: true });

// Belt and braces: a close or a reload with something still unsaved.
window.addEventListener('beforeunload', (e) => {
  if (!dirty.value) return;
  e.preventDefault();
  e.returnValue = '';
});

/**
 * Put the work away before anything acts on it.
 *
 * Every step from here reads the saved row, not the page — the drafts, the
 * review and the send all do. An unsaved edit would otherwise go out as the
 * previous version, which is the kind of mistake nobody notices until it has
 * sent.
 */
async function saveFirst() {
  if (!dirty.value) return true;
  clearTimeout(autosave);
  await save();
  return !dirty.value;
}

// ── The three messages, put into AWeber ──
// Its editor has nowhere to paste a built HTML email, so the drafts are made
// through the API and picked up by hand when the automation is built.
const makingDrafts = ref(false);
const draftsMade = ref<{ tier: string; subject: string; id?: number; skipped?: boolean }[] | null>(null);
// Reported beside the button rather than in the banner at the top of the page.
// This step sits a long way down the send steps, and a failure shown up there
// is a failure nobody sees: the button simply appears to do nothing.
const draftsError = ref('');

async function createDrafts() {
  makingDrafts.value = true; draftsError.value = ''; draftsMade.value = null;
  try {
    if (!(await saveFirst())) throw new Error('Could not save first, so nothing was created.');
    const res = await apiFetch('/.netlify/functions/newsletter-aweber', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: month.value, action: 'drafts' }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(failureMessage(res.status, d.error));
    draftsMade.value = d.drafts ?? [];
  } catch (e) {
    draftsError.value = e instanceof Error ? e.message : 'Could not create the drafts.';
  } finally {
    makingDrafts.value = false;
  }
}

// ── Finishing a month, and starting the next ──
// Applying the tag marks a month sent, but that is not the only way a
// newsletter goes out, and a month that is finished should not still look like
// this month's work. Closing it is also how the next one begins: the tag, the
// rotation of guests and programs, and the partner carry-over all key off it.
const marking = ref(false);

const nextMonth = computed(() => {
  const [y, m] = month.value.split('-').map(Number);
  const d = new Date(Date.UTC(y!, m!, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
});
const nextMonthName = computed(() =>
  new Date(`${nextMonth.value}-01T12:00:00Z`).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })
);

async function markSent() {
  if (!draft.value) return;
  if (!window.confirm(`Mark ${draft.value.monthName} as sent? Do this only if it has actually gone out — it locks the tag and takes the month out of the drafting queue.`)) return;
  marking.value = true; error.value = '';
  try {
    if (!(await saveFirst())) throw new Error('Could not save first, so nothing was marked.');
    const res = await apiFetch('/.netlify/functions/admin-newsletter', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: month.value, action: 'sent' }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
    await loadIndex();
    await load();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not mark it as sent.';
  } finally {
    marking.value = false;
  }
}

/** Last month's videos, from the channel — titles have to match exactly. */
async function pullVideos() {
  if (!draft.value) return;
  const [y, m] = month.value.split('-').map(Number);
  const prev = `${m === 1 ? y! - 1 : y}-${String(m === 1 ? 12 : m! - 1).padStart(2, '0')}`;
  pullingVideos.value = true; error.value = '';
  try {
    const res = await apiFetch(`/.netlify/functions/youtube-videos?month=${prev}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    if (!d.videos.length) { error.value = `No videos found for ${prev}.`; return; }
    // kind comes from YouTube's own durations — dropping it is what turned
    // every "Watch Short:" into "Watch:".
    draft.value.videos = d.videos.map((v: { title: string; url: string; kind?: string }) =>
      ({ title: v.title, url: v.url, kind: v.kind }));
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not reach YouTube.';
  } finally {
    pullingVideos.value = false;
  }
}

const usePartner = (p: { name: string; url: string }) => {
  if (!draft.value || draft.value.partners.some((x) => x.name === p.name)) return;
  draft.value.partners.push({ name: p.name, url: p.url });
};

const addVideo = () => draft.value?.videos.push({ title: '', url: '' });
const removeVideo = (i: number) => draft.value?.videos.splice(i, 1);
/**
 * The quarter's settled foundations.
 *
 * The closing asks for them every month and they only change four times a
 * year, which is how a month went out with the placeholder still in it. Still
 * confirmed with Mona or Shawna before the quarter's first send — this saves
 * the typing, not the asking.
 */
const quarterPartners = computed(() => partnersForMonth(month.value));
function useQuarterPartners() {
  if (!draft.value) return;
  for (const p of quarterPartners.value) {
    if (!draft.value.partners.some((x) => x.name === p.name)) draft.value.partners.push({ ...p });
  }
}

const addPartner = () => draft.value?.partners.push({ name: '', url: '' });
const removePartner = (i: number) => draft.value?.partners.splice(i, 1);

const copied = ref('');

/**
 * Copy as rich text, not as markup.
 *
 * AWeber's editor accepts a rich-text paste and shows HTML source as source,
 * and a plain-text paste of the markdown arrives with every bullet and link
 * flattened — which is the whole reason a built list stopped surviving the
 * trip. Writing both flavours lets the destination choose: the editor takes
 * text/html, a plain-text field takes the markdown.
 */
async function copyRich(html: string, plain: string, what: string) {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      })]);
    } else {
      // No rich-text clipboard here; the markup is better than nothing.
      await navigator.clipboard.writeText(html);
    }
    copied.value = what;
    window.setTimeout(() => { if (copied.value === what) copied.value = ''; }, 1600);
  } catch {
    error.value = 'Copying is blocked in this browser — select the text instead.';
  }
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = what;
    window.setTimeout(() => { if (copied.value === what) copied.value = ''; }, 1600);
  } catch {
    error.value = 'Copying is blocked in this browser — select the text instead.';
  }
}

/** The plain-text flavour of one section, for whatever cannot take rich text. */
function sectionPlain(v: Version, key: string): string {
  const d = draft.value;
  if (!d) return '';
  if (key === 'section1') {
    return [
      d.guestName ? `COFFEE CHAT WITH ${d.guestName.toUpperCase()}` : '',
      d.section1,
      coffeeChatUrl.value.trim()
        ? `Watch ${d.guestName ? `${d.guestName}'s` : 'the'} full story on Coffee Chat with Mona: ${coffeeChatUrl.value.trim()}`
        : '',
    ].filter(Boolean).join('\n\n');
  }
  if (key === 'section2') return d.section2;
  if (key === 'section3') return composeSection3({ month: d.month, monthName: d.monthName, stats: d.stats, videos: d.videos });
  if (key === 'section4') return v.section4;
  if (key === 'closing') return v.closing;
  return '';
}

/** The whole version, in the order it appears in the email. */
const fullVersion = (v: Version) => {
  const d = draft.value;
  if (!d) return '';
  return [
    GREETING,
    d.guestName ? `COFFEE CHAT WITH ${d.guestName.toUpperCase()}` : '',
    d.section1,
    coffeeChatUrl.value.trim()
      ? `[Watch ${d.guestName ? `${d.guestName}'s` : 'the'} full story on Coffee Chat with Mona →](${coffeeChatUrl.value.trim()})`
      : '',
    d.section2,
    composeSection3({ month: d.month, monthName: d.monthName, stats: d.stats, videos: d.videos }),
    v.section4,
    v.closing,
    `— ${v.signature}`,
  ].filter(Boolean).join('\n\n');
};
</script>

<template>
  <DashboardLayout page-title="Newsletter">
    <!--
      Outside the loading and error guards below on purpose: a campaign email
      is a separate row in a separate table, so a month that will not load is
      no reason the campaign tool should be unreachable.
    -->
    <div class="widget tools">
      <button type="button" class="tool" :class="{ 'tool--on': tool === 'newsletter' }"
        @click="tool = 'newsletter'">Monthly newsletter</button>
      <button type="button" class="tool" :class="{ 'tool--on': tool === 'campaign' }"
        @click="tool = 'campaign'">Campaign email</button>
      <span class="tools__note">
        {{ tool === 'newsletter'
          ? 'The monthly letter — guest story, program spotlight, numbers and episodes.'
          : 'A one-off dated send: Giving Tuesday, a year-end appeal, Angel Tree.' }}
      </span>
    </div>

    <CampaignEmail v-if="tool === 'campaign'" />

    <template v-else>
    <p v-if="loading" class="state">Loading…</p>
    <p v-else-if="!draft" class="state state--err">{{ error || 'Could not load.' }}</p>

    <template v-else>
      <div class="widget bar">
        <label class="bar__f"><span>Month</span><input v-model="month" type="month" /></label>
        <span class="bar__status" :class="`bar__status--${draft.status}`">{{ draft.status === 'sent' ? 'Sent' : 'Draft' }}</span>
        <span v-if="draft.updatedBy" class="bar__meta">last edited by {{ draft.updatedBy }}</span>
        <span class="bar__spacer"></span>
        <button type="button" class="btn btn--sm" :disabled="saving" @click="save()">{{ saving ? 'Saving…' : 'Save' }}</button>
        <span v-if="saving" class="bar__meta">Saving…</span>
        <span v-else-if="dirty" class="bar__meta">Unsaved</span>
        <span v-else-if="saved" class="ok">Saved</span>
      </div>
      <p v-if="error" class="state state--err" role="alert">{{ error }}</p>

      <section v-if="months.length" class="widget block">
        <details>
          <summary class="block__title block__title--summary">Past newsletters ({{ months.length }})</summary>
          <ul class="past">
            <li v-for="m in months" :key="m.month" :class="{ 'past--current': m.month === month }">
              <button type="button" class="linkish past__open" @click="month = m.month">{{ m.monthName }}</button>
              <span class="past__status" :class="`past__status--${m.status}`">{{ m.status === 'sent' ? 'Sent' : 'Draft' }}</span>
              <span class="past__meta">{{ m.guest || 'no guest' }} · {{ m.program || 'no program' }}</span>
              <span class="past__when">{{ m.sentAt ? `sent ${when(m.sentAt)}` : m.updatedAt ? `edited ${when(m.updatedAt)}` : '' }}</span>
            </li>
          </ul>
        </details>
      </section>

      <!-- This month -->
      <section class="widget block">
        <h2 class="block__title">This month</h2>
        <div class="grid2">
          <label class="f">
            <span>Guest or partner (first name)</span>
            <input v-model="draft.guestName" type="text" />
            <em v-if="lastMonth" class="lastmo">
              Last month ({{ lastMonth.monthName }}): {{ lastMonth.guest || 'no guest recorded' }}
            </em>
          </label>
          <label class="f">
            <span>Story frame</span>
            <select v-model="draft.guestFrame">
              <option value="guest">Guest — before, support, transformation</option>
              <option value="calling">Board or community partner — why I believe</option>
            </select>
          </label>
        </div>
        <label class="f">
          <span>Section 2 program or theme</span>
          <input v-model="draft.program" type="text" placeholder="Day Shelter, Food Pantry, IFS, The Golden Girls Project, Family Center…" />
          <em v-if="lastMonth" class="lastmo">
            Last month ({{ lastMonth.monthName }}): {{ lastMonth.program || 'no program recorded' }}
          </em>
        </label>
        <label class="f">
          <span>This month's Coffee Chat episode <span class="req">required</span></span>
          <input v-model="coffeeChatUrl" type="url" placeholder="https://youtu.be/…" />
        </label>
        <p class="block__hint">
          Section 1 ends with a “Watch {{ draft.guestName || 'their' }} full story on Coffee Chat with Mona” button,
          built from this link. Without it there is no button — October sent without one.
        </p>
        <label class="f">
          <span>
            Preview text — the line that follows the subject in the inbox
            <span class="req">required</span>
            <span class="count" :class="{ 'count--over': draft.previewText.length > 140 }">{{ draft.previewText.length }}/140</span>
          </span>
          <input v-model="draft.previewText" type="text" maxlength="200" placeholder="This is what a second chance looks like at The Joseph Center" />
        </label>
        <p class="block__hint">
          Recorded here so it travels with the month, but the tool does not put it in the email — set it in AWeber
          beside the subject line. This is how each version will read in an inbox:
        </p>
        <ul class="inbox">
          <li v-for="v in versions" :key="v.id">
            <span class="inbox__who">{{ v.label }}</span>
            <span class="inbox__line">
              <strong>{{ v.subject }}</strong>
              <span class="inbox__preview"> — {{ draft.previewText || 'no preview text set' }}</span>
            </span>
            <button type="button" class="linkish" @click="copy(`${v.subject}`, `subject-${v.id}`)">
              {{ copied === `subject-${v.id}` ? 'Copied' : 'copy subject' }}
            </button>
          </li>
        </ul>
        <p v-if="pastPreviews.length" class="block__hint">
          Used before:
          <button v-for="(p, i) in pastPreviews" :key="i" type="button" class="linkish inbox__past"
            @click="draft.previewText = p.text">{{ p.text }}</button>
        </p>

        <details v-if="history.length" class="rotation">
          <summary>What has already run ({{ history.length }})</summary>
          <ul>
            <li v-for="h in history" :key="h.month">
              <strong>{{ h.monthName }}</strong> — {{ h.guest || 'no guest' }} · {{ h.program || 'no program' }}
            </li>
          </ul>
        </details>
      </section>

      <!-- Sections 1 and 2 -->
      <section class="widget block">
        <h2 class="block__title">Section 1 — {{ draft.guestFrame === 'calling' ? 'Partner story' : 'Guest story' }}</h2>
        <p class="block__hint">
          3–4 paragraphs, most resonant angle first. Must end on the bridge line:
          <button type="button" class="linkish" @click="copy(bridge, 'bridge')">{{ copied === 'bridge' ? 'Copied' : 'copy it' }}</button>
        </p>
        <div class="tools">
          <button type="button" class="btn btn--ghost btn--sm" @click="transcriptOpen = !transcriptOpen">
            {{ transcriptOpen ? 'Close' : 'Draft from a Coffee Chat transcript' }}
          </button>
        </div>

        <div v-if="transcriptOpen" class="transcript">
          <p class="block__hint">
            Drop in the caption files as they come from the edit — one per speaker, bonus included. The speaker
            is read from the end of each filename, so nothing needs marking up. The transcript is the only thing
            it works from — anything it cannot settle comes back as a question rather than a guess.
          </p>
          <label
            class="dropzone" :class="{ 'dropzone--over': dragging }"
            @dragover.prevent="dragging = true" @dragleave="dragging = false"
            @drop.prevent="dragging = false; loadTranscriptFiles($event.dataTransfer?.files)"
          >
            <input type="file" accept=".txt,.srt,.vtt" multiple class="dropzone__input"
              @change="loadTranscriptFiles(($event.target as HTMLInputElement).files); ($event.target as HTMLInputElement).value = ''" />
            <span>Drop the transcript files here, or <u>choose files</u></span>
          </label>
          <p v-if="transcriptSkipped.length" class="warn">
            Not read, because only .txt, .srt and .vtt can be:
            <strong>{{ transcriptSkipped.join(', ') }}</strong>
          </p>
          <ul v-if="transcriptFiles.length" class="dropzone__files">
            <li v-for="f in transcriptFiles" :key="f.name">
              {{ f.name }} → <strong>{{ f.speaker }}</strong><span v-if="f.bonus"> · bonus</span>
            </li>
          </ul>
          <textarea v-model="transcript" rows="8" class="body" placeholder="…or paste it here."></textarea>

          <label class="notes__label" for="draft-notes">Your notes on this conversation <span class="hint">— optional</span></label>
          <p class="block__hint">
            What to focus on, what to leave alone, anything the recording does not say. Treated as true and
            followed, but never quoted as something anyone said. Kept for every redraft.
          </p>
          <textarea id="draft-notes" v-model="notes" rows="3" class="body"
            placeholder="Focus on the sister, not the nephew. Don't mention the funeral."></textarea>

          <label class="notes__label" for="draft-withhold">Names to withhold</label>
          <p class="block__hint">
            Anyone whose name must not reach print, whatever the recording says — a child, someone who did not
            consent, a third party in a court matter. Separate them with commas. The draft is told not to use them
            and the review flags them if they turn up anyway.
          </p>
          <input id="draft-withhold" v-model="withholdNames" type="text" placeholder="Mason, Aunt Carol" />

          <label class="notes__label" for="draft-notpeople">Names that are not people <span class="hint">— optional</span></label>
          <p class="block__hint">
            Churches, partner organisations, streets — anything the first-names-only check should leave alone. It
            reads a capitalised word after a name it knows as a surname, which is right for "Dana Whitfield" and
            wrong for "Seventh Day Adventist Church". Separate them with commas.
          </p>
          <input id="draft-notpeople" v-model="notPeople" type="text"
            placeholder="Seventh Day Adventist Church, Horizon Drive" />

          <p v-if="transcriptBlocker" class="warn">
            Both buttons below are off until this is settled: {{ transcriptBlocker }}
          </p>

          <div class="actions">
            <button type="button" class="btn btn--ghost btn--sm"
              :disabled="reading || !!transcriptBlocker" @click="readTranscript">
              {{ reading ? 'Reading…' : factsOpen ? 'Read it again' : 'Read the transcript first' }}
            </button>
            <span v-if="!transcriptBlocker" class="hint">
              Check who is who and what happened when, before it writes.
            </span>
          </div>

          <div v-if="factsOpen" class="facts">
            <p class="block__hint">
              Correct anything wrong here and it is treated as settled — the draft follows this, not its own
              reading of the recording.
            </p>
            <label class="notes__label" for="fact-people">Who is in this story</label>
            <textarea id="fact-people" v-model="factPeople" rows="4" class="body"></textarea>
            <label class="notes__label" for="fact-timeline">What happened, in order</label>
            <textarea id="fact-timeline" v-model="factTimeline" rows="7" class="body"></textarea>
            <label class="notes__label" for="fact-programs">Programs, and who they served</label>
            <textarea id="fact-programs" v-model="factPrograms" rows="3" class="body"></textarea>
            <div v-if="factUncertain.length" class="gaps">
              <p class="gaps__head">It could not tell from the recording:</p>
              <ul><li v-for="(u, i) in factUncertain" :key="i">{{ u }}</li></ul>
            </div>
          </div>

          <div class="actions">
            <button type="button" class="btn btn--sm" :disabled="drafting || !!transcriptBlocker" @click="draftSection1(false)">
              {{ drafting ? 'Reading the transcript…' : `Draft the ${draft.guestFrame === 'calling' ? 'partner' : 'guest'} story` }}
            </button>
          </div>
        </div>

        <textarea v-model="draft.section1" rows="10" class="body"></textarea>

        <p v-if="appendedBridge" class="hint hint--warn">The bridge line was missing from the draft and has been added at the end — check it reads naturally there.</p>
        <div v-if="draftQuotes.length" class="quotes">
          <p class="quotes__head">Quotations used — open one to see it in the transcript:</p>
          <ul>
            <li v-for="(q, i) in draftQuotes" :key="i">
              <button type="button" class="linkish quotes__q" @click="openQuote = openQuote === i ? -1 : i">
                &ldquo;{{ q }}&rdquo;
              </button>
              <span v-if="quoteContext(q).note" class="hint"> — {{ quoteContext(q).note }}</span>
              <span v-else-if="!quoteContext(q).found" class="hint hint--warn"> — not found in the transcript, check the wording</span>
              <pre v-if="openQuote === i && quoteContext(q).found" class="quotes__context">{{ quoteContext(q).text }}</pre>
            </li>
          </ul>
        </div>

        <div v-if="hasDrafted" class="refine">
          <div v-if="draftGaps.length" class="gaps">
            <p class="gaps__head">The transcript did not settle these — answer what you can:</p>
            <div v-for="(g, i) in draftGaps" :key="i" class="gap" :class="{ 'gap--dropped': g.dropped }">
              <p class="gap__q">{{ g.question }}</p>
              <div class="gap__row">
                <input v-model="g.answer" type="text" class="gap__a" :disabled="g.dropped"
                  placeholder="What you know — left blank, it stays out" />
                <button type="button" class="btn btn--ghost btn--sm" @click="g.dropped = !g.dropped">
                  {{ g.dropped ? 'Put back' : 'Leave it out' }}
                </button>
              </div>
            </div>
          </div>

          <label class="notes__label" for="draft-instruction">What should change?</label>
          <textarea id="draft-instruction" v-model="instruction" rows="2" class="body"
            placeholder="Shorter. Lead with the grief quote. Less about the nephew."></textarea>
          <div class="actions">
            <button type="button" class="btn btn--sm" :disabled="drafting" @click="draftSection1(true)">
              {{ drafting ? 'Redrafting…' : 'Redraft' }}
            </button>
            <span class="hint">Works from the section as it stands, so your own edits are kept.</span>
          </div>
        </div>

        <div v-if="draftHistory.length" class="versions">
          <p class="versions__head">Earlier versions</p>
          <ul>
            <li v-for="(v, i) in draftHistory" :key="i">
              <button type="button" class="linkish" @click="restoreVersion(v)">Restore</button>
              <span class="versions__meta">{{ v.label }}, {{ v.at }}</span>
              <span class="versions__peek">{{ v.text.slice(0, 80) }}…</span>
            </li>
          </ul>
        </div>
      </section>

      <section class="widget block">
        <h2 class="block__title">Section 2 — Program spotlight</h2>
        <p class="block__hint">Header, hook, description, "What we provide" bullets, the month's stat paragraph, the bridge closing line, then the referral CTA.</p>
        <div class="tools">
          <button type="button" class="btn btn--ghost btn--sm" @click="spotlightOpen = !spotlightOpen">
            {{ spotlightOpen ? 'Close' : 'Draft the program spotlight' }}
          </button>
        </div>

        <div v-if="spotlightOpen" class="transcript">
          <p class="block__hint">
            It knows what {{ draft.program || 'the program' }} provides from the brand reference. What it cannot
            know is this month — figures, a new partnership, something that changed. Tell it here, and it asks
            for anything else it needs rather than estimating.
          </p>
          <textarea v-model="spotlightNotes" rows="3" class="body"
            placeholder="41 food boxes went out in August. The Marillac clinic now runs twice a month."></textarea>
          <div class="actions">
            <button type="button" class="btn btn--sm" :disabled="spotlightDrafting || !!spotlightBlocker" @click="draftSection2(false)">
              {{ spotlightDrafting ? 'Drafting…' : 'Draft the spotlight' }}
            </button>
            <span class="hint">
              {{ spotlightBlocker || 'It knows what the program provides; tell it what happened this month.' }}
            </span>
          </div>
        </div>

        <textarea v-model="draft.section2" rows="10" class="body"></textarea>

        <div v-if="spotlightDrafted" class="refine">
          <div v-if="spotlightGaps.length" class="gaps">
            <p class="gaps__head">It needed these and did not have them:</p>
            <div v-for="(g, i) in spotlightGaps" :key="i" class="gap" :class="{ 'gap--dropped': g.dropped }">
              <p class="gap__q">{{ g.question }}</p>
              <div class="gap__row">
                <input v-model="g.answer" type="text" class="gap__a" :disabled="g.dropped"
                  placeholder="What you know — left blank, it stays out" />
                <button type="button" class="btn btn--ghost btn--sm" @click="g.dropped = !g.dropped">
                  {{ g.dropped ? 'Put back' : 'Leave it out' }}
                </button>
              </div>
            </div>
          </div>

          <label class="notes__label" for="spotlight-instruction">What should change?</label>
          <textarea id="spotlight-instruction" v-model="spotlightInstruction" rows="2" class="body"
            placeholder="Shorter. Lead with the clinic. Fewer bullets."></textarea>
          <div class="actions">
            <button type="button" class="btn btn--sm" :disabled="spotlightDrafting" @click="draftSection2(true)">
              {{ spotlightDrafting ? 'Redrafting…' : 'Redraft' }}
            </button>
            <span class="hint">Works from the section as it stands, so your own edits are kept.</span>
          </div>
        </div>
      </section>

      <!-- Section 3 -->
      <section class="widget block">
        <h2 class="block__title">Section 3 — {{ section3Header }}</h2>
        <p class="block__hint">Stats come from the program directors. Never estimated, never left as placeholders.</p>
        <div class="tools">
          <button type="button" class="btn btn--ghost btn--sm" :disabled="readingSheet" @click="openSheet">
            {{ readingSheet ? 'Reading the sheet…' : sheetOpen ? 'Close' : 'Pull from the shared sheet' }}
          </button>
        </div>

        <div v-if="sheetOpen" class="sheet">
          <p v-if="sheetError" class="warn" role="alert">{{ sheetError }}</p>
          <div v-if="sheetTabs.length" class="sheet__head">
            <label class="f f--inline">
              <span>Tab</span>
              <select v-model="sheetTab" @change="readSheet">
                <option v-for="t in sheetTabs" :key="t" :value="t">{{ t }}</option>
              </select>
            </label>
            <span v-if="sheetTab" class="hint">
              Reading the <strong>{{ sheetTab }}</strong> tab — {{ sheetRows.length }} numbered row{{ sheetRows.length === 1 ? '' : 's' }} found.
            </span>
          </div>
          <p v-if="sheetTab && !sheetRows.length && !sheetError" class="warn">
            The <strong>{{ sheetTab }}</strong> tab was read, but no rows in it look like a label and a number.
            It expects the department in column A, the metric in column B and the value in column C, within the
            first 80 rows. If this month is laid out differently, say so and the reader can be taught the shape.
          </p>

          <div v-if="sheetMatches.length" class="table-scroll">
            <table class="sheet__tbl">
              <thead><tr><th>Stat</th><th>Row it was taken from</th><th class="num">Value</th></tr></thead>
              <tbody>
                <tr v-for="m in sheetMatches" :key="m.label">
                  <td>{{ m.label }}</td>
                  <td>
                    <select :value="m.row" @change="pickRow(m, Number(($event.target as HTMLSelectElement).value))">
                      <option :value="-1">— not found, pick one —</option>
                      <option v-for="r in sheetRows" :key="r.index" :value="r.index">{{ r.label }}</option>
                    </select>
                  </td>
                  <td class="num"><strong>{{ m.value || '—' }}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="sheetMatches.length" class="actions">
            <button type="button" class="btn btn--sm" @click="applySheet">Use these numbers</button>
            <span class="hint">Check each one against the row it came from before you do.</span>
          </div>

          <details v-if="sheetRows.length" class="sheet__all">
            <summary>Everything in this tab ({{ sheetRows.length }} rows)</summary>
            <div class="table-scroll">
              <table class="sheet__tbl">
                <tbody>
                  <tr v-for="r in sheetRows" :key="r.index">
                    <td>{{ r.label }}</td>
                    <td class="num"><strong>{{ r.value }}</strong></td>
                    <td class="num num--add">
                      <button type="button" class="linkish" @click="addStat(r.label, r.value, r.index)">Add as a stat</button>
                      <span v-if="statAdded && statAdded.index === r.index" class="added">
                        {{ statAdded.replaced ? 'Updated' : 'Added' }} “{{ statAdded.label }}” in the figures below
                      </span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </div>
        <p class="block__hint">
          The labels go into the email exactly as they are written here, so they say what was counted —
          "People served through IFS across 14 counties", not the slot it fills. Five is the usual month:
          meals, individuals welcomed, families served, one tied to this month's program, and one for IFS.
        </p>
        <div v-for="(_, k) in draft.stats" :key="`${statsVersion}:${k}`" class="rowline rowline--stat">
          <input :value="k" type="text" placeholder="What was counted"
            @change="renameStat(k, ($event.target as HTMLInputElement).value)" />
          <input v-model="draft.stats[k]" type="text" placeholder="Figure" />
          <button type="button" class="linkish linkish--danger" @click="removeStat(k)">Remove</button>
        </div>
        <div class="actions">
          <button type="button" class="linkish" @click="addStatRow">+ Add a figure</button>
          <span class="hint">
            {{ Object.keys(draft.stats).length }} figure{{ Object.keys(draft.stats).length === 1 ? '' : 's' }} in this month
          </span>
        </div>

        <h3 class="sub">
          Last month's Coffee Chat videos
          <button type="button" class="btn btn--ghost btn--sm" :disabled="pullingVideos" @click="pullVideos">
            {{ pullingVideos ? 'Fetching…' : 'Pull from YouTube' }}
          </button>
        </h3>
        <p class="block__hint">Titles come from the channel so they match exactly — the document is clear they are never typed or estimated.</p>
        <div v-for="(v, i) in draft.videos" :key="i" class="rowline">
          <input v-model="v.title" type="text" placeholder="Exact title as published on YouTube" />
          <input v-model="v.url" type="text" placeholder="https://youtu.be/…" />
          <button type="button" class="linkish linkish--danger" @click="removeVideo(i)">Remove</button>
        </div>
        <button type="button" class="linkish" @click="addVideo">+ Add a video</button>
      </section>

      <!-- Closing -->
      <section class="widget block">
        <h2 class="block__title">This quarter's foundation partners</h2>
        <p class="block__hint">
          Confirm with Mona or Shawna before each quarter changes.
          <span v-if="carriedPartners"> Carried over from last month — check they are still current.</span>
        </p>
        <div v-if="quarterPartners.length" class="suggest-partners">
          <span class="suggest-partners__label">{{ quarterOf(month) }}:</span>
          <button type="button" class="chip" @click="useQuarterPartners">
            {{ quarterPartners.map((p) => p.name).join(' + ') }}
          </button>
        </div>
        <div v-if="partnerHistory.length" class="suggest-partners">
          <span class="suggest-partners__label">From the home-page marquee — never featured first, then least recent:</span>
          <button
            v-for="p in partnerHistory"
            :key="p.name"
            type="button"
            class="chip"
            :title="p.months.length ? `Featured in ${p.months.join(', ')}` : 'Never featured in a newsletter'"
            @click="usePartner(p)"
          >
            {{ p.name }} <span class="chip__when">{{ p.lastUsed || 'new' }}</span>
          </button>
        </div>
        <div v-for="(p, i) in draft.partners" :key="i" class="rowline">
          <input v-model="p.name" type="text" placeholder="Peer 180" />
          <input v-model="p.url" type="text" placeholder="https://peer-180.com" />
          <button type="button" class="linkish linkish--danger" @click="removePartner(i)">Remove</button>
        </div>
        <button type="button" class="linkish" @click="addPartner">+ Add a partner</button>
      </section>

      <!-- AWeber -->
      <section v-if="plan" class="widget block">
        <h2 class="block__title">AWeber setup</h2>
        <p class="block__hint">
          Set these by hand. Applying the tag is what sends the newsletter to every active subscriber,
          so that stays with a person rather than a button here.
        </p>
        <dl class="plan">
          <dt>Monthly tag</dt><dd><code>{{ draft.aweberTag || plan.tag }}</code> — must be new; never reuse a month's tag</dd>
          <dt>Wait step</dt><dd>{{ plan.waitDays }} days, so it lands on {{ plan.endOfMonth }}</dd>
          <dt>Entry rule</dt><dd>Subscribers can enter once — confirm on all three automations</dd>
        </dl>
      </section>

      <!-- Review -->
      <section class="widget block">
        <h2 class="block__title">
          Review
          <span v-if="!issues.length" class="pill pill--ok">nothing outstanding</span>
          <span v-else class="pill pill--warn">{{ musts.length }} to fix, {{ shoulds.length }} to check</span>
          <span v-if="dismissed.length" class="pill pill--set">{{ dismissed.length }} set aside</span>
        </h2>
        <p class="block__hint">
          Every one of these is a mistake that has been caught in review before. Each one is a string test
          standing in for a judgement, though, so one of them will sometimes be wrong about a correct draft —
          when it is, set it aside with a reason rather than editing good copy to satisfy it.
        </p>
        <p v-if="!issues.length" class="ready">
          Checked and clear: terminology, the bridge line and its month, first names only, the stats and video
          titles, the AWeber tag and its year, the preview text, and this month's guest and partners.
          <template v-if="dismissed.length">
            {{ dismissed.length === 1 ? 'One item was' : `${dismissed.length} items were` }} set aside to get
            here — {{ dismissed.length === 1 ? 'it is' : 'they are' }} listed below with the reason.
          </template>
        </p>
        <ul v-if="issues.length" class="issues">
          <li v-for="i in issues" :key="i.id" class="issue" :class="`issue--${i.severity}`">
            <span class="sev" :class="`sev--${i.severity}`">{{ i.severity === 'must' ? 'Fix' : 'Check' }}</span>
            <div class="issue__body">
              <p class="issue__problem"><strong>{{ i.where }}</strong> — {{ i.problem }}</p>
              <p class="issue__fix">{{ i.fix }}</p>

              <!--
                The way out of a check that is wrong. A reason is required and
                is kept with the month, because a silenced check with nothing
                beside it cannot be told apart from one that never ran.
              -->
              <form v-if="dismissing === i.id" class="setaside__form" @submit.prevent="confirmDismiss(i)">
                <label :for="`why-${i.id}`">Why is this one wrong?</label>
                <input
                  :id="`why-${i.id}`" v-model="dismissReason" type="text" maxlength="400"
                  placeholder="The number is the Peace &amp; Justice Center's, Suite A of our building — it should stay" />
                <div class="setaside__row">
                  <button type="submit" class="btn btn--sm" :disabled="dismissReason.trim().length < 5">
                    Set it aside
                  </button>
                  <button type="button" class="linkish" @click="dismissing = ''">Cancel</button>
                  <span class="setaside__note">
                    {{ i.severity === 'must' ? 'This unblocks the send.' : 'This stops it being raised.' }}
                    This month only, and only for this exact wording.
                  </span>
                </div>
              </form>
              <button
                v-else-if="i.overridable" type="button" class="linkish setaside__open"
                @click="startDismiss(i)">This one is wrong — set it aside</button>
              <p v-else class="setaside__locked">{{ lockedReason(i.where) }}</p>
            </div>
          </li>
        </ul>

        <details v-if="dismissed.length" class="setaside">
          <summary>
            {{ dismissed.length }} set aside<template v-if="dismissedMusts"> — {{ dismissedMusts }} of
            {{ dismissedMusts === 1 ? 'them a Fix that would otherwise block the send' : 'them Fixes that would otherwise block the send' }}</template>
          </summary>
          <ul class="issues">
            <li v-for="d in dismissed" :key="d.id" class="issue issue--set">
              <span class="sev sev--set">{{ d.severity === 'must' ? 'Fix' : 'Check' }}</span>
              <div class="issue__body">
                <p class="issue__problem"><strong>{{ d.where }}</strong> — {{ d.problem }}</p>
                <p class="issue__fix">
                  “{{ d.reason }}”<template v-if="d.by"> — {{ d.by }}</template><template v-if="d.at">, {{ when(d.at) }}</template>
                </p>
                <button type="button" class="linkish setaside__open" @click="restore(d)">
                  Put it back in the review
                </button>
              </div>
            </li>
          </ul>
        </details>

        <p v-if="staleOverrides.length" class="block__hint">
          {{ staleOverrides.length }} earlier set-aside{{ staleOverrides.length === 1 ? '' : 's' }}
          {{ staleOverrides.length === 1 ? 'matches' : 'match' }} nothing in the review now — the copy has
          changed since, so {{ staleOverrides.length === 1 ? 'it is' : 'they are' }} doing nothing.
          <button type="button" class="linkish" @click="clearStale()">Clear them</button>
        </p>
      </section>

      <!-- Sending -->
      <section class="widget block">
        <h2 class="block__title">Send</h2>
        <p class="block__hint">
          Applying the month's tag is what triggers the automations, so it is the send itself.
          Building the automations stays in AWeber — their API does not cover Campaigns at all.
        </p>

        <div class="tools">
          <button type="button" class="btn btn--ghost btn--sm" :disabled="checking" @click="checkSend">
            {{ checking ? 'Checking AWeber…' : 'Check everything' }}
          </button>
        </div>

        <div class="finish">
          <template v-if="draft.status === 'sent'">
            <p class="ok">{{ draft.monthName }} is marked sent{{ draft.sentAt ? ` — ${when(draft.sentAt)}` : '' }}.</p>
            <div class="actions">
              <button type="button" class="btn btn--sm" @click="month = nextMonth">Start {{ nextMonthName }}</button>
              <span class="hint">
                A fresh month, with this quarter's partners carried over and a tag of its own.
              </span>
            </div>
          </template>
          <template v-else>
            <div class="actions">
              <button type="button" class="btn btn--ghost btn--sm" :disabled="marking" @click="markSent">
                {{ marking ? 'Marking…' : `Mark ${draft.monthName} as sent` }}
              </button>
              <span class="hint">
                Applying the tag does this by itself. Use this when it went out another way, or when the tag
                run finished but some subscribers failed.
              </span>
            </div>
          </template>
        </div>

        <template v-if="sendState">
          <p v-if="sendState.error" class="warn" role="alert">
            {{ sendState.error }}
            <template v-if="sendState.missingScopes?.length">
              <br />Run <code>node scripts/aweber-oauth.mjs</code> to reauthorize.
            </template>
          </p>

          <template v-if="sendState.totals">
            <dl class="plan">
              <dt>Tag</dt><dd><code>{{ sendState.tag }}</code></dd>
              <dt>Subscribers</dt><dd>{{ sendState.totals.active }} active of {{ sendState.totals.subscribers }}</dd>
              <dt>To tag</dt><dd>{{ sendState.totals.toTag }}<span v-if="sendState.totals.alreadyTagged"> ({{ sendState.totals.alreadyTagged }} already have it)</span></dd>
              <dt>Wait step</dt><dd v-if="sendState.plan">{{ sendState.plan.waitDays }} days, landing {{ sendState.plan.endOfMonth }}</dd>
            </dl>

            <div v-if="sendState.audience" class="audience">
              <p class="audience__head">Who receives which version</p>
              <ul class="audience__list">
                <li v-for="(n, tier) in sendState.audience.perTier" :key="tier" v-show="n">
                  <strong>{{ n }}</strong> {{ tier }}
                </li>
              </ul>
              <p v-if="sendState.audience.untagged.length" class="hint">
                {{ sendState.audience.untagged.length }} carry no tier tag, so they get the community-friend version — nothing excludes them.
              </p>
              <p v-if="sendState.audience.overlapping.length" class="warn">
                <strong>{{ sendState.audience.overlapping.length }}
                subscriber{{ sendState.audience.overlapping.length === 1 ? '' : 's' }} will receive nothing at all.</strong>
                Each automation excludes every other tier, so holding two tier tags means being excluded from all three.
                AWeber still reports a successful send.
                <br />
                <span v-for="o in sendState.audience.overlapping" :key="o.email" class="audience__over">
                  {{ o.email }} — {{ o.tags.join(' + ') }}
                </span>
              </p>
              <p v-if="sendState.partiallyTagged" class="hint">
                Some subscribers already carry this tag. Re-running skips them — but if it was applied by hand, the automations may have already fired.
              </p>
            </div>

            <p v-if="sendState.status === 'sent'" class="ok">This month has already been sent.</p>

            <template v-else-if="sendState.blocking?.length">
              <p class="warn">
                {{ sendState.blocking.length }} thing{{ sendState.blocking.length === 1 ? '' : 's' }} still to fix before this can go out.
                Sending is blocked until {{ sendState.blocking.length === 1 ? 'it is' : 'they are' }} cleared.
              </p>
              <!--
                Listed here as well as in the Review block above, because this
                is the list that stops the send — pointing at another section
                for it meant a blocked send with nothing on screen to fix.
              -->
              <ul class="issues">
                <li v-for="(i, n) in sendState.blocking" :key="n" class="issue issue--must">
                  <span class="sev sev--must">Fix</span>
                  <div>
                    <p class="issue__problem"><strong>{{ i.where }}</strong> — {{ i.problem }}</p>
                    <p class="issue__fix">{{ i.fix }}</p>
                  </div>
                </li>
              </ul>
            </template>

            <template v-else>
              <p class="ready">Nothing outstanding in the review.</p>
              <!--
                A dismissed Fix is the reason this says "nothing outstanding"
                rather than being clear on its own merits, and the moment to
                say so is the one before the tag goes on.
              -->
              <p v-if="sendState.dismissedMusts" class="hint">
                {{ sendState.dismissedMusts }} must-fix{{ sendState.dismissedMusts === 1 ? ' was' : 'es were' }} set
                aside to get here. The reasons are in the Review block above.
              </p>

              <!--
                The tag is the last step, not the next one. Everything between
                the review passing and the send happens in AWeber by hand,
                because its API covers neither Campaigns nor the message
                library — so the order lives here as a list rather than in
                somebody's memory.
              -->
              <ol class="steps">
                <li>
                  <strong>Put the three messages into AWeber.</strong>
                  Built from what is saved here and created as drafts, subject lines and all.
                  <div class="actions">
                    <button type="button" class="btn btn--sm" :disabled="makingDrafts" @click="createDrafts">
                      {{ makingDrafts ? 'Creating the drafts…' : 'Create the three drafts in AWeber' }}
                    </button>
                    <span class="hint">Saves first, so the drafts match what is on screen. Run it twice and it will not duplicate — a draft with the same subject is left alone. Only drafts created here are visible to it, so one built by hand in AWeber will not stop a second being made.</span>
                  </div>
                  <p v-if="draftsError" class="warn" role="alert">{{ draftsError }}</p>
                  <ul v-if="draftsMade" class="drafts">
                    <li v-for="d in draftsMade" :key="d.subject">
                      <strong>{{ d.tier }}</strong> — {{ d.subject }}
                      <span class="hint">{{ d.skipped ? 'already in AWeber, left alone' : 'created' }}</span>
                    </li>
                  </ul>
                  <p v-if="draftsMade" class="hint">
                    The drafts open with <code>{{ GREETING }}</code> — AWeber substitutes it, and the
                    <code>or "friend"</code> is the fallback that stops it reading “Hi ,” for a subscriber with no
                    first name. Check it renders on a test send before the month goes out, and fix the same tag in
                    any older automation still greeting without a fallback.
                  </p>
                  <p v-if="draftsMade" class="hint">
                    Set the preview text on each one in AWeber — the API does not carry it.
                    <template v-if="draft.previewText">Copy it: <button type="button" class="linkish" @click="copy(draft.previewText, 'steps-preview')">{{ copied === 'steps-preview' ? 'Copied' : draft.previewText }}</button></template>
                  </p>
                </li>
                <li>
                  <strong>Build or update the three automations.</strong>
                  Campaigns → one per tier. Trigger: tag applied, <code>{{ sendState.tag }}</code>. Then a wait of
                  {{ sendState.plan?.waitDays ?? 0 }} days, then send that tier's draft from step 1.
                  Each one excludes the other tiers' tags —
                  <span v-for="v in versions" :key="v.id" class="steps__tier">
                    <strong>{{ v.label }}</strong> excludes <code>{{ v.excludes.join(', ') }}</code>.
                  </span>
                </li>
                <li>
                  <strong>Check last month's automations are off</strong>, so an old one cannot fire on a
                  subscriber who has just been tagged.
                </li>
                <li>
                  <strong>Apply the tag below.</strong> That is the send. Expect it to take a few
                  minutes and to pause along the way: AWeber allows 120 requests a minute, tagging is
                  one request per subscriber, and it waits out each limit and carries on by itself.
                  Leave the tab open until it says the month is sent.
                </li>
              </ol>

              <label class="attest">
                <input v-model="automationsUpdated" type="checkbox" />
                <span>
                  Steps 1–4 are done, and all three automations trigger on <code>{{ sendState.tag }}</code>.
                  <em>Nothing here can check this — AWeber's API does not expose Campaigns. If they still point at
                  last month's tag, this sends to nobody and reports success.</em>
                </span>
              </label>
              <div class="actions">
                <input v-model="confirmTag" type="text" :placeholder="sendState.tag" class="confirm" />
                <button type="button" class="btn btn--danger btn--sm" :disabled="sending || !automationsUpdated || confirmTag !== sendState.tag" @click="applyTag">
                  {{ sending
                    ? (sendWaiting
                        ? `Waiting out AWeber's limit — ${sendWaiting}s`
                        : (sendProgress ? `Tagging… ${sendProgress.tagged} of ${sendProgress.active}` : 'Tagging subscribers…'))
                    : `Apply the tag to ${sendState.totals.toTag} subscribers` }}
                </button>
              </div>
            </template>
          </template>

          <p v-if="sending && sendWaiting" class="hint">
            AWeber has had its 120 requests for this minute and stops answering for sixty seconds.
            Nothing has gone wrong and nobody is tagged twice — this picks up where it stopped.
          </p>

          <div v-if="sendResult" class="result">
            <p><strong>{{ sendResult.added }}</strong> tagged<span v-if="sendResult.already">, {{ sendResult.already }} already had it</span><span v-if="sendResult.failed">, <strong>{{ sendResult.failed }} failed</strong></span>.</p>
            <p v-if="sendResult.failed" class="hint">
              Run it again — the ones already tagged are skipped. Failed: {{ sendResult.failedEmails.join(', ') }}
            </p>
            <p v-else-if="sendResult.markedSent" class="ok">Marked as sent.</p>
          </div>
        </template>
      </section>

      <!-- The three versions -->
      <section class="widget block">
        <h2 class="block__title">The three versions</h2>
        <nav class="tabs">
          <button v-for="v in versions" :key="v.id" type="button" class="tab" :class="{ 'tab--on': openVersion === v.id }" @click="openVersion = v.id">{{ v.label }}</button>
        </nav>
        <template v-for="v in versions" :key="v.id">
          <div v-if="openVersion === v.id" class="version">
            <dl class="plan">
              <dt>Subject</dt><dd>{{ v.subject }}</dd>
              <dt>Preview text</dt><dd>{{ draft.previewText || '(not set)' }}</dd>
              <dt>Signature</dt><dd>{{ v.signature }}</dd>
              <dt>Excludes</dt><dd><code>{{ v.excludes.join(', ') }}</code></dd>
            </dl>
            <div class="version__actions">
              <button type="button" class="btn btn--sm" @click="copy(showHtml && htmlVersions[v.id] ? htmlVersions[v.id]! : fullVersion(v), v.id)">
                {{ copied === v.id ? 'Copied' : showHtml ? 'Copy the HTML' : 'Copy this version' }}
              </button>
              <button type="button" class="linkish" @click="copy(v.subject, v.id + '-subject')">
                {{ copied === v.id + '-subject' ? 'Copied' : 'Copy subject line' }}
              </button>
              <button type="button" class="linkish" :disabled="!draft.previewText"
                @click="copy(draft.previewText, v.id + '-preview')">
                {{ copied === v.id + '-preview' ? 'Copied' : 'Copy preview text' }}
              </button>
              <span class="version__spacer"></span>
              <button type="button" class="linkish" :disabled="buildingHtml" @click="showHtml && Object.keys(htmlVersions).length ? (showHtml = false) : buildHtml()">
                {{ buildingHtml ? 'Building…' : showHtml ? 'Show plain text' : 'Build email HTML' }}
              </button>
            </div>
            <div v-if="htmlSections[v.id]" class="sections">
              <span class="sections__label">Copy one section, as rich text:</span>
              <button v-for="sec in SECTION_LABELS" :key="sec.key" type="button" class="linkish"
                :disabled="!htmlSections[v.id]?.[sec.key]"
                @click="copyRich(htmlSections[v.id]![sec.key]!, sectionPlain(v, sec.key), `${v.id}-${sec.key}`)">
                {{ copied === `${v.id}-${sec.key}` ? 'Copied' : sec.label }}
              </button>
              <p class="block__hint">
                Pastes into AWeber's editor as formatted text — bullets stay bullets and links stay links.
                Whole-message HTML, for its HTML block, is below.
              </p>
            </div>
            <p v-if="showHtml" class="block__hint">
              Paste this into AWeber's HTML mode. Inline styles and tables throughout, 600px wide — what email clients need rather than what a browser would.
            </p>
            <pre class="preview">{{ showHtml && htmlVersions[v.id] ? htmlVersions[v.id] : fullVersion(v) }}</pre>
          </div>
        </template>
      </section>
    </template>
    </template>
  </DashboardLayout>
</template>

<style scoped>
.tools { display: flex; align-items: center; gap: .5rem; flex-wrap: wrap; margin-bottom: 1.25rem; padding: .7rem 1.25rem; }
.tool { background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--border-radius); padding: .4rem .85rem; font: inherit; font-size: .8125rem; color: var(--color-text-secondary); cursor: pointer; }
.tool--on { background: var(--color-surface); color: var(--color-text); border-color: var(--color-primary-strong); font-weight: 600; }
.tools__note { font-size: .75rem; color: var(--color-text-secondary); margin-left: .4rem; }

.block { margin-bottom: 1.25rem; }
.block__title { font-family: var(--font-heading); font-size: 1rem; margin: 0 0 .35rem; display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
.block__hint { font-size: .8125rem; color: var(--color-text-secondary); margin: 0 0 1rem; line-height: 1.55; }
.lastmo {
  display: block;
  margin-top: 4px;
  font-style: italic;
  font-size: 12px;
  color: var(--color-text-secondary);
}
.added {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  font-style: italic;
  color: var(--color-text-secondary);
  text-align: right;
}
.num--add { white-space: normal; }

.state { color: var(--color-text-secondary); }
.state--err { color: #8a1f1f; }
.sub { font-family: var(--font-heading); font-size: .8125rem; margin: 1.1rem 0 .5rem; }

.bar { display: flex; align-items: center; gap: .9rem; flex-wrap: wrap; margin-bottom: 1.25rem; padding: .85rem 1.25rem; }
.bar__f { display: flex; align-items: center; gap: .4rem; font-size: .75rem; color: var(--color-text-secondary); }
.bar__spacer { flex: 1; }
.bar__meta { font-size: .7rem; color: var(--color-text-secondary); }
.bar__status { font-size: .7rem; font-weight: 600; padding: .15rem .5rem; border-radius: 999px; }
.bar__status--draft { color: #8a5a1f; background: color-mix(in srgb, #8a5a1f 12%, transparent); }
.bar__status--sent { color: #14532d; background: color-mix(in srgb, #14532d 12%, transparent); }

.pill { font-size: .65rem; font-weight: 600; padding: .12rem .5rem; border-radius: 999px; }
.pill--ok { color: #14532d; background: color-mix(in srgb, #14532d 12%, transparent); }
.pill--warn { color: #8a5a1f; background: color-mix(in srgb, #8a5a1f 12%, transparent); }

.finish { border-top: 1px solid var(--color-border); margin-top: 1rem; padding-top: .8rem; }
.steps { margin: .9rem 0; padding-left: 1.2rem; font-size: .8125rem; line-height: 1.65; }
.steps li { margin-bottom: .5rem; }
.drafts { list-style: none; margin: .5rem 0; padding: 0; font-size: .8125rem; }
.drafts li { padding: .15rem 0; }
.steps__tier { display: block; color: var(--color-text-secondary); font-size: .75rem; }
.issues { list-style: none; margin: 0; padding: 0; display: grid; gap: .45rem; }
.issue { display: flex; gap: .6rem; align-items: flex-start; padding: .55rem .7rem; background: var(--color-bg); border-radius: var(--border-radius); border-left: 3px solid var(--color-border); }
.issue--must { border-left-color: #8a1f1f; }
.issue--should { border-left-color: #8a5a1f; }
.sev { font-size: .6rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: .1rem .35rem; border-radius: 3px; flex-shrink: 0; margin-top: .1rem; }
.sev--must { color: #8a1f1f; background: color-mix(in srgb, #8a1f1f 12%, transparent); }
.sev--should { color: #8a5a1f; background: color-mix(in srgb, #8a5a1f 12%, transparent); }
.issue__problem { margin: 0; font-size: .8125rem; }
.issue__fix { margin: .15rem 0 0; font-size: .75rem; color: var(--color-text-secondary); line-height: 1.5; }
.issue__body { min-width: 0; }
.issue--set { border-left-color: var(--color-border); opacity: .85; }
.sev--set { color: var(--color-text-secondary); background: color-mix(in srgb, var(--color-text-secondary) 10%, transparent); }
.pill--set { color: var(--color-text-secondary); background: color-mix(in srgb, var(--color-text-secondary) 12%, transparent); }
.setaside { margin-top: .7rem; font-size: .8125rem; }
.setaside > summary { cursor: pointer; color: var(--color-text-secondary); font-size: .75rem; padding: .2rem 0; }
.setaside > ul { margin-top: .45rem; }
.setaside__open { margin-top: .3rem; font-size: .72rem; }
.setaside__locked { margin: .3rem 0 0; font-size: .72rem; color: var(--color-text-secondary); line-height: 1.5; }
.setaside__form { margin-top: .45rem; display: grid; gap: .3rem; }
.setaside__form label { font-size: .7rem; font-weight: 600; color: var(--color-text-secondary); }
.setaside__form input { width: 100%; }
.setaside__row { display: flex; gap: .55rem; align-items: center; flex-wrap: wrap; }
.setaside__note { font-size: .7rem; color: var(--color-text-secondary); }

.f { display: block; margin-bottom: .7rem; }
.f > span { display: block; font-family: var(--font-heading); font-size: .65rem; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--color-text-secondary); margin-bottom: .25rem; }
.f input, .f select { width: 100%; }
input, select, textarea { padding: .45rem .55rem; font: inherit; font-size: .8125rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: var(--color-text); }
.body { width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .8125rem; line-height: 1.65; resize: vertical; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; }
@media (max-width: 700px) { .grid2 { grid-template-columns: 1fr; } }
.rowline { display: grid; grid-template-columns: 1fr 1fr auto; gap: .5rem; margin-bottom: .45rem; align-items: center; }
@media (max-width: 700px) { .rowline { grid-template-columns: 1fr; } }
.rowline--stat { grid-template-columns: 1fr 7rem auto; }
@media (max-width: 700px) { .rowline--stat { grid-template-columns: 1fr; } }

.plan { display: grid; grid-template-columns: minmax(7rem, 9rem) 1fr; gap: .3rem .9rem; margin: 0 0 .9rem; font-size: .8125rem; }
.plan dt { font-family: var(--font-heading); font-size: .65rem; letter-spacing: .05em; text-transform: uppercase; color: var(--color-text-secondary); }
.plan dd { margin: 0; }
.plan code { background: var(--color-bg); padding: .05rem .3rem; border-radius: 3px; }

.tools { margin: .9rem 0; }
.sheet { border: 1px solid var(--color-border); border-radius: var(--border-radius); padding: .8rem; margin-bottom: .9rem; background: var(--color-bg); }
.sheet__head { display: flex; align-items: center; gap: .9rem; flex-wrap: wrap; margin-bottom: .7rem; }
.f--inline { display: flex; align-items: center; gap: .4rem; margin: 0; }
.f--inline > span { margin: 0; }
.sheet__all { margin-top: .8rem; font-size: .8125rem; }
.sheet__all summary { cursor: pointer; color: var(--color-text-secondary); }
.sheet__tbl { width: 100%; border-collapse: collapse; font-size: .8125rem; }
.sheet__tbl th { text-align: left; font-family: var(--font-heading); font-size: .65rem; letter-spacing: .05em; text-transform: uppercase; color: var(--color-text-secondary); padding: .3rem .4rem; border-bottom: 1px solid var(--color-border); }
.sheet__tbl td { padding: .35rem .4rem; border-bottom: 1px solid var(--color-border); vertical-align: middle; }
.sheet__tbl select { width: 100%; max-width: 22rem; }
.warn { font-size: .8125rem; color: #8a5a1f; background: color-mix(in srgb, #8a5a1f 8%, transparent); border-radius: var(--border-radius); padding: .6rem .7rem; margin: 0 0 .7rem; line-height: 1.5; }
.transcript { border: 1px solid var(--color-border); border-radius: var(--border-radius); padding: .8rem; margin-bottom: .8rem; background: var(--color-bg); }
.transcript .body { margin-bottom: .6rem; }
.dropzone { position: relative; display: block; margin-top: .6rem; border: 2px dashed var(--color-border); border-radius: var(--border-radius); padding: 1rem; text-align: center; cursor: pointer; margin-bottom: .6rem; font-size: .9rem; }
.dropzone--over { border-color: var(--color-primary); background: var(--color-surface); }
.dropzone__input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.dropzone__files { margin: 0 0 .6rem; padding-left: 1.1rem; font-size: .85rem; }
.quotes__q { text-align: left; }
.quotes__context { white-space: pre-wrap; font-size: .8rem; background: var(--color-bg); border-left: 3px solid var(--color-border); padding: .5rem .6rem; margin: .3rem 0 .6rem; max-height: 14rem; overflow: auto; font-family: inherit; }
.inbox { list-style: none; margin: 0 0 .8rem; padding: 0; font-size: .85rem; }
.inbox li { display: flex; flex-wrap: wrap; gap: .5rem; align-items: baseline; padding: .2rem 0; }
.inbox__who { color: var(--color-text-secondary); min-width: 9rem; }
.inbox__line { flex: 1; min-width: 0; }
.inbox__preview { color: var(--color-text-secondary); }
.inbox__past { display: block; text-align: left; margin-top: .2rem; }
.past { list-style: none; margin: .4rem 0 0; padding: 0; font-size: .9rem; }
.past li { display: flex; flex-wrap: wrap; gap: .5rem; align-items: baseline; padding: .25rem 0; border-bottom: 1px solid var(--color-border); }
.past--current { font-weight: 600; }
.past__open { font-weight: 600; }
.past__status { font-size: .75rem; text-transform: uppercase; letter-spacing: .03em; color: var(--color-text-secondary); }
.past__status--sent { color: var(--color-primary-strong); }
.past__meta, .past__when { color: var(--color-text-secondary); }
.past__when { margin-left: auto; white-space: nowrap; }
.block__title--summary { cursor: pointer; }
.facts { border-top: 1px solid var(--color-border); margin-top: .6rem; padding-top: .6rem; }
.notes__label { display: block; font-weight: 600; font-size: .9rem; margin-bottom: .2rem; }
.refine { border-top: 1px solid var(--color-border); margin-top: .8rem; padding-top: .8rem; }
.gap { margin-bottom: .6rem; }
.gap--dropped { opacity: .55; }
.gap__q { margin: 0 0 .25rem; font-size: .9rem; }
.gap__row { display: flex; gap: .4rem; align-items: center; }
.gap__a { flex: 1; min-width: 0; padding: .4rem .5rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-bg); color: var(--color-text); }
.versions { margin-top: .8rem; font-size: .85rem; }
.versions__head { font-weight: 600; margin: 0 0 .3rem; }
.versions ul { list-style: none; margin: 0; padding: 0; }
.versions li { display: flex; gap: .5rem; align-items: baseline; padding: .15rem 0; }
.versions__meta { color: var(--color-text-secondary); white-space: nowrap; }
.versions__peek { color: var(--color-text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.actions { display: flex; align-items: center; gap: .8rem; flex-wrap: wrap; margin: .9rem 0; }
.hint { font-size: .75rem; color: var(--color-text-secondary); margin: .4rem 0 0; }
.hint--warn { color: #8a5a1f; }
.quotes, .gaps { margin-top: .7rem; padding: .6rem .8rem; border-radius: var(--border-radius); }
.quotes { background: var(--color-bg); }
.gaps { background: color-mix(in srgb, #8a5a1f 8%, transparent); }
.quotes__head, .gaps__head { margin: 0 0 .3rem; font-size: .8125rem; font-weight: 600; }
.gaps__head { color: #8a5a1f; }
.quotes ul, .gaps ul { margin: 0; padding-left: 1.1rem; }
.quotes li, .gaps li { font-size: .8125rem; margin-bottom: .25rem; line-height: 1.5; }
.version__spacer { flex: 1; }

.suggest-partners { display: flex; flex-wrap: wrap; gap: .35rem; align-items: center; margin-bottom: .8rem; }
.suggest-partners__label { font-size: .75rem; color: var(--color-text-secondary); }
.chip { background: var(--color-bg); border: 1px solid var(--color-border); border-radius: 999px; padding: .2rem .6rem; font: inherit; font-size: .75rem; cursor: pointer; color: var(--color-text); }
.chip:hover { border-color: var(--color-primary-strong); color: var(--color-primary-strong); }
.chip__when { color: var(--color-text-secondary); font-size: .7rem; }
.rotation { font-size: .75rem; color: var(--color-text-secondary); margin-top: .4rem; }
.rotation summary { cursor: pointer; }
.rotation ul { margin: .4rem 0 0; padding-left: 1.1rem; }
.rotation li { margin-bottom: .15rem; }
.attest { display: flex; gap: .5rem; align-items: flex-start; margin: 0 0 .8rem; font-size: .8125rem; line-height: 1.5; }
.attest input { margin-top: .2rem; flex-shrink: 0; }
.attest em { display: block; color: var(--color-text-secondary); font-size: .75rem; margin-top: .2rem; }
.attest code { background: var(--color-bg); padding: .05rem .3rem; border-radius: 3px; }
.audience { margin: .3rem 0 .9rem; }
.audience__head { margin: 0 0 .3rem; font-family: var(--font-heading); font-size: .65rem; letter-spacing: .05em; text-transform: uppercase; color: var(--color-text-secondary); }
.audience__list { list-style: none; margin: 0 0 .5rem; padding: 0; display: flex; flex-wrap: wrap; gap: .9rem; font-size: .8125rem; }
.audience__over { display: block; font-size: .75rem; margin-top: .2rem; }
.ready { font-size: .8125rem; color: #14532d; margin: 0 0 .6rem; }
.confirm { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; min-width: 14rem; }
.result { margin-top: .8rem; padding: .65rem .8rem; background: var(--color-bg); border-radius: var(--border-radius); font-size: .8125rem; }
.result p { margin: 0 0 .25rem; }
.btn--danger { background: #8a1f1f; }
.btn--ghost { background: none; color: var(--color-text-secondary); border: 1px solid var(--color-border); }

.tabs { display: flex; gap: .4rem; flex-wrap: wrap; margin-bottom: 1rem; }
.tab { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--border-radius); padding: .35rem .7rem; font: inherit; font-size: .8125rem; cursor: pointer; color: var(--color-text); }
.tab--on { border-color: var(--color-primary-strong); color: var(--color-primary-strong); font-weight: 600; }
.version__actions { display: flex; gap: .9rem; align-items: center; margin-bottom: .8rem; }
.req { font-size: .6875rem; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; color: var(--color-warning, #b4690e); }
.count { font-size: .6875rem; color: var(--color-text-secondary); margin-left: .35rem; }
.count--over { color: var(--color-danger, #b3261e); font-weight: 600; }
.sections { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem; margin: .5rem 0 .75rem; }
.sections__label { font-size: .8125rem; color: var(--color-text-secondary); }
.sections .block__hint { flex-basis: 100%; margin: .15rem 0 0; }
.preview { background: var(--color-bg); border: 1px solid var(--color-border); border-radius: var(--border-radius); padding: .9rem; font-size: .75rem; line-height: 1.6; white-space: pre-wrap; word-break: break-word; max-height: 32rem; overflow-y: auto; margin: 0; }

.btn { background: var(--color-primary-strong); color: #fff; border: 0; border-radius: var(--border-radius); font-weight: 600; cursor: pointer; }
.btn--sm { padding: .4rem .9rem; font-size: .8125rem; }
.btn:disabled { opacity: .6; cursor: not-allowed; }
.ok { font-size: .75rem; color: var(--color-primary-strong); }
.linkish { background: none; border: 0; padding: 0; font: inherit; font-size: .75rem; color: var(--color-text-secondary); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.linkish:hover { color: var(--color-text); }
.linkish--danger { color: #8a1f1f; }
</style>
