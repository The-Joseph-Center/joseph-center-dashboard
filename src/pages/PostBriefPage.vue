<script setup lang="ts">
/**
 * Send a story for social media.
 *
 * Rendered entirely from src/lib/postBrief.ts — the questions, which ones
 * show, what is required and whether a brief can be posted all come from the
 * tested module, so this page cannot drift from the rules the server applies.
 *
 * Built for a phone: staff send these from the pantry floor or the shelter,
 * with the photos already on the phone in their hand. Uploads start the
 * moment files are chosen and run while the rest is filled in.
 *
 * Nothing is lost to a closed tab. Answers are kept in this browser as they
 * are typed, and finished uploads are already in the shared drive, so coming
 * back picks up exactly where it stopped.
 */
import { ref, reactive, computed, watch, onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { Upload, X, CheckCircle, AlertTriangle, Film, ImageIcon, RotateCcw, Loader2 } from 'lucide-vue-next';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { apiFetch } from '@/lib/api';
import { useAuthStore } from '@/stores/useAuthStore';
import { uploadToDrive } from '@/lib/driveUpload';
import {
  SECTIONS, LIMITS, visibleQuestions, missingAnswers, postability,
  type Answers, type AnswerValue, type MediaRef, type Question, type CoffeeChatHandoff, type Postability,
} from '@/lib/postBrief';

const auth = useAuthStore();
const DRAFT_KEY = 'jc-post-brief-draft:v1';

const answers = reactive<Answers>({});
const problems = reactive<Record<string, string>>({});

// ─── Questions ────────────────────────────────────────────────────────────

const sections = computed(() => {
  const shown = visibleQuestions(answers);
  return SECTIONS
    .map((s) => ({ ...s, questions: shown.filter((q) => q.section === s.id) }))
    .filter((s) => s.questions.length > 0);
});

function set(id: string, value: AnswerValue) {
  answers[id] = value;
  delete problems[id];
}

function onText(id: string, e: Event) {
  set(id, (e.target as HTMLInputElement | HTMLTextAreaElement).value);
}

function toggle(id: string, value: string) {
  const now = Array.isArray(answers[id]) ? [...(answers[id] as string[])] : [];
  const i = now.indexOf(value);
  if (i >= 0) now.splice(i, 1);
  else now.push(value);
  set(id, now);
}

const has = (id: string, value: string) => Array.isArray(answers[id]) && (answers[id] as string[]).includes(value);
const textOf = (id: string) => (typeof answers[id] === 'string' ? (answers[id] as string) : '');
const hintFor = (q: Question) => q.options?.find((o) => o.value === answers[q.id])?.hint;
const maxFor = (q: Question) => (q.kind === 'longtext' ? LIMITS.longtext : q.kind === 'email' ? LIMITS.email : LIMITS.text);

// ─── Photos and video ─────────────────────────────────────────────────────

interface Item {
  key: string;
  name: string;
  mime: string;
  size: number;
  sent: number;
  state: 'waiting' | 'uploading' | 'done' | 'failed';
  error?: string;
  ref?: MediaRef;
  preview?: string;
}

const items = ref<Item[]>([]);
const files = new Map<string, File>(); // kept for a retry; gone after a reload
const pending: string[] = [];
let running = false;

const uploading = computed(() => items.value.some((i) => i.state === 'waiting' || i.state === 'uploading'));

function syncMedia() {
  const refs = items.value.filter((i) => i.state === 'done' && i.ref).map((i) => i.ref!);
  if (refs.length) set('media', refs);
  else delete answers.media;
}

function onFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  for (const file of Array.from(input.files ?? [])) {
    if (items.value.length >= LIMITS.media) break;
    const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    files.set(key, file);
    items.value.push({
      key, name: file.name, mime: file.type, size: file.size, sent: 0, state: 'waiting',
      // Phones' HEIC photos will not preview on every browser; a broken
      // thumbnail falls back to the icon.
      preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
    });
    pending.push(key);
  }
  input.value = '';
  void run();
}

async function run() {
  if (running) return;
  running = true;
  while (pending.length) {
    const key = pending.shift()!;
    const item = items.value.find((i) => i.key === key);
    const file = files.get(key);
    if (item && file) await upload(item, file);
  }
  running = false;
}

async function upload(item: Item, file: File) {
  item.state = 'uploading';
  item.sent = 0;
  item.error = undefined;
  try {
    const res = await apiFetch('/.netlify/functions/post-brief-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name, mime: file.type, size: file.size }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.uploadUrl) throw new Error(data.error || 'Could not start the upload.');
    const done = await uploadToDrive(file, data.uploadUrl, (sent) => { item.sent = sent; });
    item.ref = { id: done.id, name: file.name, mime: file.type };
    item.state = 'done';
    syncMedia();
  } catch (err) {
    item.state = 'failed';
    item.error = (err as Error).message || 'Upload failed.';
  }
}

function retry(item: Item) {
  if (!files.has(item.key)) return;
  item.state = 'waiting';
  pending.push(item.key);
  void run();
}

function remove(item: Item) {
  // A finished file stays in "Incoming uploads" — harmless, and tagged with
  // who sent it — but it is no longer part of this brief.
  items.value = items.value.filter((i) => i.key !== item.key);
  const p = pending.indexOf(item.key);
  if (p >= 0) pending.splice(p, 1);
  if (item.preview) URL.revokeObjectURL(item.preview);
  files.delete(item.key);
  syncMedia();
}

const size = (n: number) => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const percent = (i: Item) => (i.size ? Math.round((i.sent / i.size) * 100) : 0);
const isVideo = (i: Item) => i.mime.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(i.name);

// ─── Can it be posted? ────────────────────────────────────────────────────

const safety = computed(() => postability(answers));

// ─── Draft ────────────────────────────────────────────────────────────────

const restoredAt = ref<number | null>(null);

onMounted(() => {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    const draft = JSON.parse(raw) as { savedAt: number; answers: Answers };
    if (!draft?.answers || !Object.keys(draft.answers).length) return;
    Object.assign(answers, draft.answers);
    const refs = Array.isArray(draft.answers.media) ? (draft.answers.media as MediaRef[]) : [];
    items.value = refs.map((r) => ({
      key: r.id, name: r.name, mime: r.mime, size: 0, sent: 0, state: 'done' as const, ref: r,
    }));
    restoredAt.value = draft.savedAt;
  } catch { /* an unreadable draft is just no draft */ }
});

watch(answers, () => {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ savedAt: Date.now(), answers }));
  } catch { /* storage full or blocked: the form still works */ }
}, { deep: true });

function startOver() {
  for (const k of Object.keys(answers)) delete answers[k];
  for (const k of Object.keys(problems)) delete problems[k];
  for (const i of items.value) if (i.preview) URL.revokeObjectURL(i.preview);
  items.value = [];
  files.clear();
  pending.length = 0;
  restoredAt.value = null;
  try { localStorage.removeItem(DRAFT_KEY); } catch { /* fine */ }
}

const when = (t: number) =>
  new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

// ─── Sending ──────────────────────────────────────────────────────────────

interface Result {
  id: number;
  state: 'ready' | 'hold' | 'failed';
  folderUrl: string | null;
  postability?: Postability;
  coffeeChat?: CoffeeChatHandoff | null;
  error?: string;
}

const sending = ref(false);
const error = ref('');
const result = ref<Result | null>(null);

function show(id: string) {
  document.getElementById(`q-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function send() {
  error.value = '';
  const missing = missingAnswers(answers);
  if (missing.length) {
    for (const id of missing) problems[id] = 'This one is needed.';
    show(missing[0]!);
    return;
  }
  if (uploading.value) {
    error.value = 'Still uploading — it can be sent as soon as the files finish.';
    return;
  }
  sending.value = true;
  try {
    const res = await apiFetch('/.netlify/functions/post-briefs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      result.value = data as Result;
      startOver();
    } else if (data.id) {
      // Saved, but the photos could not be filed. Still a success for them.
      result.value = { id: data.id, state: 'failed', folderUrl: null, error: data.error };
      startOver();
    } else {
      error.value = data.error || 'Could not send it. Your answers are still here — try again.';
      for (const p of (data.problems ?? []) as { id: string; message: string }[]) problems[p.id] = p.message;
      const first = (data.problems ?? [])[0]?.id;
      if (first) show(first);
    }
  } catch {
    error.value = 'Could not reach the dashboard. Your answers are still here — try again.';
  } finally {
    sending.value = false;
  }
}

function another() {
  result.value = null;
  window.scrollTo({ top: 0 });
}
</script>

<template>
  <DashboardLayout page-title="Send a story">
    <div class="brief">
      <!-- Sent -->
      <section v-if="result" class="done" aria-live="polite">
        <CheckCircle :size="44" class="done__icon" />
        <h2 class="done__title">Thank you — brief #{{ result.id }} is in.</h2>

        <p v-if="result.state === 'ready'" class="done__text">
          Your photos are in <strong>Ready to post</strong> in the shared drive.
        </p>
        <template v-else-if="result.state === 'hold'">
          <p class="done__text">
            Your photos are in <strong>On hold — check first</strong>, so nobody posts them before
            this is sorted:
          </p>
          <ul class="done__reasons">
            <li v-for="r in result.postability?.reasons ?? []" :key="r">{{ r }}</li>
          </ul>
        </template>
        <p v-else class="done__text done__text--warn">{{ result.error }}</p>
        <p v-if="result.folderUrl" class="done__text">
          <a :href="result.folderUrl" target="_blank" rel="noopener">Open the folder</a>
        </p>

        <template v-if="result.coffeeChat">
          <p v-if="result.coffeeChat.status === 'invite' && auth.can('coffeeChatInvite')" class="done__text">
            {{ result.coffeeChat.name }} would like to talk with Mona.
            <RouterLink :to="result.coffeeChat.invitePath">Send the Coffee Chat invitation</RouterLink>
          </p>
          <p v-else-if="result.coffeeChat.status === 'invite'" class="done__text">
            {{ result.coffeeChat.name }} would like to talk with Mona — the Coffee Chat invitation
            will come from the team.
          </p>
          <p v-else-if="result.coffeeChat.status === 'needs-contact'" class="done__text">
            For the Coffee Chat invitation we will need {{ result.coffeeChat.name }}’s email or phone.
          </p>
          <p v-else-if="result.coffeeChat.status === 'ask-first'" class="done__text">
            When you can, ask {{ result.coffeeChat.name }} whether they would talk with Mona on Coffee Chat.
          </p>
        </template>

        <button class="btn" @click="another">Send another</button>
      </section>

      <template v-else>
        <p class="brief__intro">
          Something happen worth sharing? Tell us what happened and send the photos — we will write the
          post. A few minutes now is all it takes.
        </p>

        <div v-if="restoredAt" class="note note--info">
          <span>Picked up where you left off ({{ when(restoredAt) }}).</span>
          <button class="link" @click="startOver">Start over</button>
        </div>

        <section v-for="s in sections" :key="s.id" class="sec">
          <h2 class="sec__title">{{ s.label }}</h2>

          <div
            v-for="q in s.questions"
            :id="`q-${q.id}`"
            :key="q.id"
            class="q"
            :class="{ 'q--problem': problems[q.id] }"
          >
            <!-- Buttons and checkboxes: a group with a legend -->
            <fieldset v-if="(q.kind === 'choice' && q.display !== 'dropdown') || q.kind === 'multi'" class="q__group">
              <legend class="q__prompt">
                {{ q.prompt }} <span v-if="!q.required" class="q__opt">optional</span>
              </legend>
              <p v-if="q.help" class="q__help">{{ q.help }}</p>
              <div class="choices">
                <label
                  v-for="o in q.options"
                  :key="o.value"
                  class="choice"
                  :class="{ 'choice--on': q.kind === 'multi' ? has(q.id, o.value) : answers[q.id] === o.value }"
                >
                  <input
                    v-if="q.kind === 'multi'"
                    type="checkbox"
                    :checked="has(q.id, o.value)"
                    @change="toggle(q.id, o.value)"
                  />
                  <input
                    v-else
                    type="radio"
                    :name="q.id"
                    :checked="answers[q.id] === o.value"
                    @change="set(q.id, o.value)"
                  />
                  <span>{{ o.label }}</span>
                </label>
              </div>
            </fieldset>

            <!-- Photos and video -->
            <div v-else-if="q.kind === 'media'">
              <p class="q__prompt">{{ q.prompt }}</p>
              <p v-if="q.help" class="q__help">{{ q.help }}</p>
              <label class="drop" for="f-media">
                <Upload :size="22" />
                <strong>Add photos or video</strong>
                <span>Up to {{ LIMITS.media }}. They upload while you finish the rest.</span>
              </label>
              <input
                id="f-media"
                class="sr-only"
                type="file"
                accept="image/*,video/*"
                multiple
                :disabled="items.length >= LIMITS.media"
                @change="onFiles"
              />
              <ul v-if="items.length" class="files">
                <li v-for="it in items" :key="it.key" class="file" :class="`file--${it.state}`">
                  <img v-if="it.preview" :src="it.preview" alt="" class="file__thumb" @error="it.preview = undefined" />
                  <span v-else class="file__thumb file__thumb--icon">
                    <Film v-if="isVideo(it)" :size="20" /><ImageIcon v-else :size="20" />
                  </span>
                  <span class="file__body">
                    <span class="file__name">{{ it.name }}</span>
                    <span class="file__meta">
                      <template v-if="it.state === 'done'">Uploaded<template v-if="it.size"> · {{ size(it.size) }}</template></template>
                      <template v-else-if="it.state === 'uploading'">{{ percent(it) }}% of {{ size(it.size) }}</template>
                      <template v-else-if="it.state === 'waiting'">Waiting…</template>
                      <template v-else>{{ it.error }}</template>
                    </span>
                    <span v-if="it.state === 'uploading'" class="bar"><span :style="{ width: `${percent(it)}%` }" /></span>
                  </span>
                  <button v-if="it.state === 'failed' && files.has(it.key)" class="icon-btn" :aria-label="`Try ${it.name} again`" @click="retry(it)">
                    <RotateCcw :size="16" />
                  </button>
                  <button class="icon-btn" :aria-label="`Remove ${it.name}`" @click="remove(it)">
                    <X :size="16" />
                  </button>
                </li>
              </ul>
            </div>

            <!-- Everything else: a labelled field -->
            <template v-else>
              <label class="q__prompt" :for="`f-${q.id}`">
                {{ q.prompt }} <span v-if="!q.required" class="q__opt">optional</span>
              </label>
              <p v-if="q.help" class="q__help">{{ q.help }}</p>

              <select
                v-if="q.kind === 'choice'"
                :id="`f-${q.id}`"
                class="input"
                :value="textOf(q.id)"
                @change="onText(q.id, $event)"
              >
                <option value="" disabled>Choose one…</option>
                <option v-for="o in q.options" :key="o.value" :value="o.value">{{ o.label }}</option>
              </select>
              <textarea
                v-else-if="q.kind === 'longtext'"
                :id="`f-${q.id}`"
                class="input input--long"
                rows="5"
                :maxlength="maxFor(q)"
                :placeholder="q.placeholder"
                :value="textOf(q.id)"
                @input="onText(q.id, $event)"
              />
              <input
                v-else
                :id="`f-${q.id}`"
                class="input"
                :type="q.kind === 'date' ? 'date' : q.kind === 'email' ? 'email' : 'text'"
                :inputmode="q.kind === 'email' ? 'email' : undefined"
                :maxlength="q.kind === 'date' ? undefined : maxFor(q)"
                :placeholder="q.placeholder"
                :value="textOf(q.id)"
                @input="onText(q.id, $event)"
              />
              <p v-if="q.kind === 'choice' && hintFor(q)" class="q__hint">{{ hintFor(q) }}</p>
            </template>

            <p v-if="problems[q.id]" class="q__problem" role="alert">{{ problems[q.id] }}</p>
          </div>
        </section>

        <!-- Before sending -->
        <div v-if="safety.status !== 'clear'" class="note" :class="safety.status === 'blocked' ? 'note--hold' : 'note--care'">
          <AlertTriangle :size="18" class="note__icon" />
          <div>
            <p class="note__lead">
              You can still send this. It will wait in <strong>On hold — check first</strong> until
              someone has looked at:
            </p>
            <ul>
              <li v-for="r in safety.reasons" :key="r">{{ r }}</li>
            </ul>
          </div>
        </div>

        <p v-if="error" class="note note--hold" role="alert">{{ error }}</p>

        <div class="send">
          <button class="btn" :disabled="sending" @click="send">
            <Loader2 v-if="sending" :size="16" class="spin" />
            {{ sending ? 'Sending…' : uploading ? 'Send when uploads finish' : 'Send it' }}
          </button>
          <p class="send__note">Sent as {{ auth.email || auth.displayName }}.</p>
        </div>
      </template>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.brief { max-width: 44rem; }

.brief__intro {
  color: var(--color-text-muted, #5c5c5c);
  font-size: 0.9375rem;
  line-height: 1.65;
  margin: 0 0 1.5rem;
}

.sec {
  border-top: 1px solid var(--color-border, #e7e1d3);
  padding-top: 1.25rem;
  margin-top: 1.5rem;
}
.sec__title {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-primary, #1d5f55);
  margin: 0 0 1rem;
}

.q { margin-bottom: 1.375rem; scroll-margin-top: 5rem; }
.q__group { border: 0; padding: 0; margin: 0; min-width: 0; }
.q__prompt {
  display: block;
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--color-text, #262626);
  margin: 0 0 0.25rem;
  padding: 0;
}
.q__opt { font-weight: 400; font-size: 0.75rem; color: var(--color-text-muted, #5c5c5c); margin-left: 0.25rem; }
.q__help, .q__hint {
  font-size: 0.8125rem;
  line-height: 1.5;
  color: var(--color-text-muted, #5c5c5c);
  margin: 0 0 0.5rem;
}
.q__hint { margin: 0.375rem 0 0; }
.q__problem { color: #9a3412; font-size: 0.8125rem; margin: 0.375rem 0 0; }
.q--problem .input, .q--problem .choice { border-color: #c2410c; }

.input {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--color-border, #ddd6c6);
  border-radius: 0.5rem;
  font: inherit;
  font-size: 1rem; /* 16px stops iOS zooming into the field */
  background: var(--color-surface, #fff);
  color: var(--color-text, #262626);
}
.input--long { resize: vertical; min-height: 7rem; line-height: 1.5; }
.input:focus-visible { outline: 2px solid var(--color-primary, #1d5f55); outline-offset: 1px; }

.choices { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.choice {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.875rem;
  min-height: 2.75rem; /* a thumb-sized target */
  box-sizing: border-box;
  border: 1px solid var(--color-border, #ddd6c6);
  border-radius: 999px;
  font-size: 0.9375rem;
  cursor: pointer;
  background: var(--color-surface, #fff);
  max-width: 100%;
}
.choice input { accent-color: var(--color-primary, #1d5f55); margin: 0; flex: none; }
.choice--on { border-color: var(--color-primary, #1d5f55); background: #eef5f3; }
.choice:has(input:focus-visible) { outline: 2px solid var(--color-primary, #1d5f55); outline-offset: 1px; }

.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.25rem;
  padding: 1.25rem;
  border: 2px dashed var(--color-border, #ddd6c6);
  border-radius: 0.75rem;
  text-align: center;
  cursor: pointer;
  color: var(--color-primary, #1d5f55);
}
.drop span { font-size: 0.8125rem; color: var(--color-text-muted, #5c5c5c); }
.drop:hover { background: var(--color-bg-subtle, #f7f5ee); }
#f-media:focus-visible + .files, .drop:focus-within { outline: 2px solid var(--color-primary, #1d5f55); }

.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}

.files { list-style: none; margin: 0.75rem 0 0; padding: 0; display: grid; gap: 0.5rem; }
.file {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.5rem;
  border: 1px solid var(--color-border, #e7e1d3);
  border-radius: 0.5rem;
  min-width: 0;
}
.file--failed { border-color: #c2410c; background: #fff7ed; }
.file__thumb { width: 3rem; height: 3rem; object-fit: cover; border-radius: 0.375rem; flex: none; }
.file__thumb--icon {
  display: flex; align-items: center; justify-content: center;
  background: var(--color-bg-subtle, #f7f5ee); color: var(--color-text-muted, #5c5c5c);
}
.file__body { display: flex; flex-direction: column; gap: 0.125rem; flex: 1; min-width: 0; }
.file__name { font-size: 0.875rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file__meta { font-size: 0.75rem; color: var(--color-text-muted, #5c5c5c); }
.file--failed .file__meta { color: #9a3412; }
.bar { height: 4px; background: #e7e1d3; border-radius: 2px; overflow: hidden; }
.bar span { display: block; height: 100%; background: var(--color-primary, #1d5f55); transition: width 0.2s; }

.icon-btn {
  flex: none;
  display: inline-flex; align-items: center; justify-content: center;
  width: 2.5rem; height: 2.5rem;
  border: 0; border-radius: 0.375rem; background: transparent;
  color: var(--color-text-muted, #5c5c5c); cursor: pointer;
}
.icon-btn:hover { background: var(--color-bg-subtle, #f7f5ee); }

.note {
  display: flex;
  gap: 0.625rem;
  align-items: flex-start;
  padding: 0.75rem 0.875rem;
  border-radius: 0.375rem;
  font-size: 0.875rem;
  line-height: 1.5;
  margin: 1.25rem 0 0;
}
.note ul { margin: 0.25rem 0 0; padding-left: 1.125rem; }
.note__lead { margin: 0; }
.note__icon { flex: none; margin-top: 0.125rem; }
.note--info { background: #eef5f3; justify-content: space-between; align-items: center; margin: 0 0 0.5rem; }
.note--care { background: #fbf4dc; border-left: 3px solid #caa230; }
.note--hold { background: #fff1e6; border-left: 3px solid #c77547; }

.send { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; margin: 1.5rem 0 2rem; }
.send__note { font-size: 0.75rem; color: var(--color-text-muted, #5c5c5c); margin: 0; }

.btn {
  display: inline-flex; align-items: center; gap: 0.5rem;
  padding: 0.75rem 1.375rem;
  min-height: 2.75rem;
  border: 0; border-radius: 0.5rem;
  background: var(--color-primary, #1d5f55); color: #fff;
  font: inherit; font-weight: 600; cursor: pointer;
}
.btn:disabled { opacity: 0.6; cursor: default; }
.link { background: none; border: 0; padding: 0; color: var(--color-primary, #1d5f55); font: inherit; text-decoration: underline; cursor: pointer; }

.done { text-align: center; padding: 2rem 1rem; }
.done__icon { color: var(--color-primary, #1d5f55); }
.done__title { font-size: 1.25rem; margin: 0.75rem 0; }
.done__text { line-height: 1.6; margin: 0 0 0.75rem; }
.done__text--warn { color: #8a5a1f; }
.done__reasons { display: inline-block; text-align: left; margin: 0 0 1rem; }

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) {
  .spin { animation: none; }
  .bar span { transition: none; }
}
</style>
