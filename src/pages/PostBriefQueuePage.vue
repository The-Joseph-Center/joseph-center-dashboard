<script setup lang="ts">
/**
 * The content team's queue of post briefs: what is waiting, what may be
 * posted, and what the last person did. Rules live in postBriefQueue.ts;
 * this page shows them and asks for a note where one is needed.
 */
import { ref, computed, onMounted, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { FolderOpen, AlertTriangle, Mic, Loader2 } from 'lucide-vue-next';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { apiFetch } from '@/lib/api';
import { useAuthStore } from '@/stores/useAuthStore';
import { STATE_LABELS, STALE_AFTER_DAYS, daysSince, type QueueState, type ActionId, type FolderCheck } from '@/lib/postBriefQueue';
import type { CoffeeChatHandoff, Postability } from '@/lib/postBrief';
import { SHOT_CATEGORIES } from '@/lib/photoLibrary';

interface LogEntry { at: number; by: string; action: string; note: string | null }
interface Brief {
  id: number; state: QueueState; eventDate: string | null; kind: string | null; title: string;
  submittedBy: string; submittedAt: number; updatedAt: number | null; updatedBy: string | null;
  claimedBy: string | null; claimedAt: number | null; folderUrl: string | null;
  folder: FolderCheck | null; stuck: boolean; failure: string | null; postability: Postability;
  lines: { id: string; prompt: string; value: string }[];
  mediaCount: number; hasVideo: boolean; slots: string[];
  coffeeChat: CoffeeChatHandoff | null; coffeeChatStatus: 'invited' | 'not-now' | null;
  actions: ActionId[]; log: LogEntry[];
  library: { category: string } | null;
}
interface ActionInfo { label: string; notePrompt: string | null; noteRequired: boolean }

const auth = useAuthStore();
const view = ref<'open' | 'done'>('open');
const loading = ref(true);
const error = ref('');
const briefs = ref<Brief[]>([]);
const counts = ref<Record<string, number>>({});
const driveProblem = ref<string | null>(null);
const actionInfo = ref<Record<string, ActionInfo>>({});

// One action at a time, with its note box open on the brief it belongs to.
const asking = ref<{ id: number; action: ActionId } | null>(null);
const note = ref('');
const busy = ref<number | null>(null);
const messages = ref<Record<number, { text: string; bad: boolean }>>({});

const me = computed(() => (auth.email ?? '').toLowerCase());
const today = new Date();

const who = (email: string | null) => {
  if (!email) return 'someone';
  if (email.toLowerCase() === me.value) return 'you';
  return email.split('@')[0]!;
};
const when = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const dateLabel = (d: string | null) => {
  if (!d) return 'No date';
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};
const ago = (d: string | null) => {
  const n = daysSince(d, today);
  if (n === null) return '';
  if (n < 0) return `in ${-n} day${n === -1 ? '' : 's'}`;
  if (n === 0) return 'today';
  return `${n} day${n === 1 ? '' : 's'} ago`;
};
const stale = (b: Brief) => b.state === 'ready' && (daysSince(b.eventDate, today) ?? 0) > STALE_AFTER_DAYS;

const ACTION_WORDS: Record<string, string> = {
  claim: 'took this on', release: 'let it go', clear: 'cleared it', hold: 'put it on hold',
  posted: 'marked it posted', unused: 'set it aside', reopen: 'brought it back', refile: 'filed it again',
  note: 'noted', 'coffee-invited': 'sent the Coffee Chat invitation', 'coffee-not-now': 'held off on Coffee Chat',
  library: 'added photos to the photo library',
};

// ─── Copying a cleared brief's photos into the photo library ─────────────
interface LibFile { id: string; name: string; mimeType: string; on: boolean }
const lib = ref<{ id: number; files: LibFile[]; category: string; confirmed: boolean; loading: boolean; error: string } | null>(null);

async function openLibrary(b: Brief) {
  lib.value = { id: b.id, files: [], category: b.library?.category ?? 'building', confirmed: false, loading: true, error: '' };
  try {
    const res = await apiFetch(`/.netlify/functions/photo-library?brief=${b.id}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    if (!d.eligible?.ok) throw new Error(d.eligible?.reason || 'These photos cannot go in the library.');
    if (lib.value?.id === b.id) lib.value.files = (d.files as Omit<LibFile, 'on'>[]).map((f) => ({ ...f, on: true }));
  } catch (e) {
    if (lib.value?.id === b.id) lib.value.error = e instanceof Error ? e.message : 'Could not load the photos.';
  } finally {
    if (lib.value?.id === b.id) lib.value.loading = false;
  }
}

async function saveLibrary(b: Brief) {
  const l = lib.value;
  if (!l || l.id !== b.id) return;
  busy.value = b.id; l.error = '';
  try {
    const res = await apiFetch('/.netlify/functions/photo-library', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'from-brief', briefId: b.id, category: l.category, confirmed: l.confirmed,
        fileIds: l.files.filter((f) => f.on).map((f) => f.id) }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    const where = SHOT_CATEGORIES.find((c) => c.id === l.category)?.folder ?? 'the library';
    lib.value = null;
    await load();
    messages.value[b.id] = { text: `Copied ${d.added} into ${where}.`, bad: false };
  } catch (e) {
    l.error = e instanceof Error ? e.message : 'Could not copy them.';
  } finally {
    busy.value = null;
  }
}

const summary = computed(() => {
  const c = counts.value;
  const bits: string[] = [];
  if (c.ready) bits.push(`${c.ready} ready to post`);
  if (c.hold) bits.push(`${c.hold} on hold`);
  const trouble = (c.failed ?? 0) + (c.filing ?? 0);
  if (trouble) bits.push(`${trouble} with a filing problem`);
  return bits.length ? bits.join(' · ') : 'Nothing waiting.';
});

async function load() {
  loading.value = true; error.value = '';
  try {
    const res = await apiFetch(`/.netlify/functions/post-brief-queue?view=${view.value}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    briefs.value = d.briefs; counts.value = d.counts; driveProblem.value = d.driveProblem;
    actionInfo.value = d.actions;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load the queue.';
  } finally {
    loading.value = false;
  }
}
onMounted(load);
watch(view, load);

function start(b: Brief, action: ActionId) {
  const info = actionInfo.value[action];
  if (info?.notePrompt) { asking.value = { id: b.id, action }; note.value = ''; return; }
  void run(b, action, '');
}

async function run(b: Brief, action: ActionId, text: string) {
  busy.value = b.id;
  delete messages.value[b.id];
  try {
    const res = await apiFetch('/.netlify/functions/post-brief-queue', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: b.id, action, note: text }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    asking.value = null; note.value = '';
    await load();
    if (d.warning) messages.value[b.id] = { text: d.warning, bad: true };
  } catch (e) {
    messages.value[b.id] = { text: e instanceof Error ? e.message : 'Could not save.', bad: true };
  } finally {
    busy.value = null;
  }
}

const primary = (a: ActionId) => ['clear', 'posted', 'refile'].includes(a);
</script>

<template>
  <DashboardLayout page-title="Story queue">
    <div class="widget head">
      <div>
        <p class="head__lead">{{ summary }}</p>
        <p class="head__sub">
          Briefs staff sent from <RouterLink to="/story">Send a story</RouterLink>. Each brief's photos sit in a folder in the
          shared drive's <em>Post briefs</em>, and the folder moves when its status changes, so Metricool shows the same thing.
        </p>
      </div>
      <div class="seg" role="group" aria-label="Show">
        <button class="seg__b" :class="{ 'seg__b--on': view === 'open' }" :aria-pressed="view === 'open'" @click="view = 'open'">To do</button>
        <button class="seg__b" :class="{ 'seg__b--on': view === 'done' }" :aria-pressed="view === 'done'" @click="view = 'done'">Posted & set aside</button>
      </div>
    </div>

    <p v-if="driveProblem" class="state state--warn" role="status">{{ driveProblem }}</p>
    <p v-if="loading" class="state">Loading…</p>
    <p v-else-if="error" class="state state--err" role="alert">{{ error }}</p>
    <p v-else-if="!briefs.length" class="state">
      {{ view === 'open' ? 'No briefs waiting.' : 'Nothing posted or set aside yet.' }}
    </p>

    <template v-else>
    <article v-for="b in briefs" :key="b.id" class="widget card" :class="`card--${b.state}`">
      <header class="card__head">
        <span class="pill" :class="`pill--${b.state}`">{{ STATE_LABELS[b.state] }}</span>
        <h2 class="card__title">{{ b.title }}</h2>
      </header>
      <p class="card__meta">
        <strong>{{ dateLabel(b.eventDate) }}</strong><template v-if="b.eventDate"> · {{ ago(b.eventDate) }}</template>
        · {{ b.mediaCount ? `${b.mediaCount} file${b.mediaCount === 1 ? '' : 's'}${b.hasVideo ? ', with video' : ''}` : 'no photos' }}
        · sent by {{ who(b.submittedBy) }} {{ when(b.submittedAt) }}
        <template v-if="b.slots.length && (b.state === 'ready' || b.state === 'hold')"> · suits {{ b.slots.join(' / ') }}</template>
      </p>
      <p v-if="b.claimedBy" class="card__claim">
        {{ who(b.claimedBy) === 'you' ? 'You are' : `${who(b.claimedBy)} is` }} on this, since {{ when(b.claimedAt!) }}.
      </p>

      <!-- What needs attention, worst first. -->
      <ul class="flags">
        <li v-if="b.failure" class="flag flag--bad"><AlertTriangle :size="14" /> Filing failed: {{ b.failure }}</li>
        <li v-if="b.stuck" class="flag flag--bad"><AlertTriangle :size="14" /> Filing never finished. Try filing again.</li>
        <li v-if="b.folder?.status === 'missing'" class="flag flag--bad">
          <AlertTriangle :size="14" /> Its folder is gone from Post briefs. It may be in the shared drive's trash.
        </li>
        <li v-if="b.folder?.status === 'elsewhere'" class="flag flag--warn">
          <AlertTriangle :size="14" /> Its folder was moved by hand to “{{ STATE_LABELS[b.folder.in] }}”. Use the buttons below so the queue and Drive agree.
        </li>
        <template v-if="b.state === 'hold' || b.state === 'ready'">
          <li v-for="r in b.postability.reasons" :key="r" class="flag" :class="b.state === 'hold' ? 'flag--warn' : ''">{{ r }}</li>
        </template>
        <li v-if="stale(b)" class="flag flag--warn">More than {{ STALE_AFTER_DAYS }} days since it happened. Still worth posting, or set it aside?</li>
      </ul>

      <!-- Coffee Chat follow-up -->
      <div v-if="b.coffeeChat" class="coffee">
        <Mic :size="16" aria-hidden="true" />
        <p v-if="b.coffeeChatStatus === 'invited'">Coffee Chat: invitation sent to {{ b.coffeeChat.name }}.</p>
        <p v-else-if="b.coffeeChatStatus === 'not-now'">Coffee Chat: held off for now (see the log).</p>
        <p v-else-if="b.coffeeChat.status === 'invite'">
          {{ b.coffeeChat.name }} ({{ b.coffeeChat.connection }}) said yes to Coffee Chat.
          <RouterLink v-if="auth.can('coffeeChatInvite')" :to="b.coffeeChat.invitePath">Open the invitation, filled in</RouterLink>
          <template v-else>Let whoever sends Coffee Chat invitations know.</template>
        </p>
        <p v-else-if="b.coffeeChat.status === 'needs-contact'">
          {{ b.coffeeChat.name }} said yes to Coffee Chat, but no email came with it. Ask {{ who(b.submittedBy) }} for one.
        </p>
        <p v-else>
          {{ who(b.submittedBy) }} thinks {{ b.coffeeChat.name }} might do Coffee Chat but hasn't asked yet. Check with {{ who(b.submittedBy) }}.
        </p>
      </div>

      <div class="actions">
        <a v-if="b.folderUrl && b.folder?.status !== 'missing'" class="btn btn--ghost" :href="b.folderUrl" target="_blank" rel="noopener">
          <FolderOpen :size="16" aria-hidden="true" /> Open folder
        </a>
        <button
          v-for="a in b.actions" :key="a" class="btn" :class="primary(a) ? '' : 'btn--ghost'"
          :disabled="busy === b.id" @click="start(b, a)"
        >{{ b.claimedBy && b.claimedBy !== me && a === 'claim' ? 'Take it over' : actionInfo[a]?.label ?? a }}</button>
        <button v-if="b.library && lib?.id !== b.id" class="btn btn--ghost" :disabled="busy === b.id" @click="openLibrary(b)">
          Add to library
        </button>
        <Loader2 v-if="busy === b.id" :size="16" class="spin" aria-label="Saving" />
      </div>

      <form v-if="lib?.id === b.id" class="ask libpick" @submit.prevent="saveLibrary(b)">
        <p class="libpick__lead">Copy photos into the "use any time" photo library. This brief's folder stays as it is.</p>
        <p v-if="lib.loading" class="muted">Loading its photos…</p>
        <template v-else-if="lib.files.length">
          <fieldset class="libpick__files">
            <legend>Which ones? (open the folder to look)</legend>
            <label v-for="f in lib.files" :key="f.id"><input v-model="f.on" type="checkbox" /> {{ f.name }}</label>
          </fieldset>
          <label class="libpick__cat">Into
            <select v-model="lib.category">
              <option v-for="c in SHOT_CATEGORIES" :key="c.id" :value="c.id">{{ c.folder }}</option>
            </select>
          </label>
          <label class="libpick__ok">
            <input v-model="lib.confirmed" type="checkbox" />
            Everyone recognizable in these can be posted again over the next year, by whoever is posting.
          </label>
        </template>
        <p v-if="lib.error" class="msg msg--bad" role="status">{{ lib.error }}</p>
        <div class="ask__row">
          <button v-if="lib.files.length" class="btn" type="submit"
            :disabled="busy === b.id || !lib.confirmed || !lib.files.some((f) => f.on)">
            Copy {{ lib.files.filter((f) => f.on).length }} to the library
          </button>
          <button class="link" type="button" @click="lib = null">Cancel</button>
        </div>
      </form>

      <form v-if="asking?.id === b.id" class="ask" @submit.prevent="run(b, asking!.action, note)">
        <label :for="`note-${b.id}`">{{ actionInfo[asking.action]?.notePrompt }}</label>
        <textarea :id="`note-${b.id}`" v-model="note" rows="2" maxlength="1000" class="ask__box" />
        <div class="ask__row">
          <button class="btn" type="submit" :disabled="busy === b.id || (actionInfo[asking.action]?.noteRequired && !note.trim())">
            {{ actionInfo[asking.action]?.label }}
          </button>
          <button class="link" type="button" @click="asking = null">Cancel</button>
        </div>
      </form>

      <p v-if="messages[b.id]" class="msg" :class="{ 'msg--bad': messages[b.id]!.bad }" role="status">{{ messages[b.id]!.text }}</p>

      <details class="more">
        <summary>The brief{{ b.log.length ? ` and its log (${b.log.length})` : '' }}</summary>
        <dl class="answers">
          <template v-for="l in b.lines" :key="l.id">
            <dt>{{ l.prompt }}</dt>
            <dd>{{ l.value }}</dd>
          </template>
        </dl>
        <ol v-if="b.log.length" class="log">
          <li v-for="(e, i) in b.log" :key="i">
            <span class="log__when">{{ when(e.at) }}</span>
            {{ who(e.by) }} {{ ACTION_WORDS[e.action] ?? e.action }}<template v-if="e.note">: “{{ e.note }}”</template>
          </li>
        </ol>
      </details>
    </article>
    </template>
  </DashboardLayout>
</template>

<style scoped>
.state { color: var(--color-text-secondary); font-size: .875rem; }
.state--err { color: #8a1f1f; }
.state--warn { color: #8a5a1f; }

.head { display: flex; flex-wrap: wrap; gap: 1rem; align-items: end; justify-content: space-between; margin-bottom: 1rem; }
.head__lead { font-size: 1.05rem; margin: 0 0 .25rem; }
.head__sub { font-size: .8125rem; color: var(--color-text-secondary); margin: 0; max-width: 70ch; line-height: 1.5; }
.seg { display: flex; flex-wrap: wrap; gap: .3rem; }
.seg__b { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--border-radius); padding: .4rem .7rem; font: inherit; font-size: .8125rem; cursor: pointer; color: var(--color-text); }
.seg__b--on { border-color: var(--color-primary-strong); color: var(--color-primary-strong); font-weight: 600; }

.card { margin-bottom: 1rem; max-width: 56rem; }
.card--failed, .card--filing { border-left: 4px solid #b42318; }
.card--hold { border-left: 4px solid #c77547; }
.card--ready { border-left: 4px solid var(--color-primary-strong); }
.card__head { display: flex; flex-wrap: wrap; gap: .5rem .75rem; align-items: center; }
.card__title { font-size: 1rem; margin: 0; overflow-wrap: anywhere; }
.card__meta { font-size: .8125rem; color: var(--color-text-secondary); margin: .4rem 0 0; }
.card__claim { font-size: .8125rem; margin: .35rem 0 0; font-weight: 600; }

.pill { font-size: .7rem; text-transform: uppercase; letter-spacing: .04em; font-weight: 700; border-radius: 999px; padding: .15rem .55rem; white-space: nowrap; background: var(--color-bg); color: var(--color-text-secondary); }
.pill--ready { color: var(--color-primary-strong); background: color-mix(in srgb, var(--color-primary-strong) 12%, transparent); }
.pill--hold { color: #8a4a1f; background: #fff1e6; }
.pill--failed, .pill--filing { color: #8a1f1f; background: #fde8e8; }

.flags { list-style: none; padding: 0; margin: .6rem 0 0; display: grid; gap: .3rem; }
.flag { font-size: .8125rem; line-height: 1.45; display: flex; gap: .4rem; align-items: baseline; color: var(--color-text-secondary); }
.flag svg { flex: none; position: relative; top: 2px; }
.flag--warn { color: #8a4a1f; }
.flag--bad { color: #8a1f1f; font-weight: 600; }

.coffee { display: flex; gap: .5rem; align-items: baseline; margin: .75rem 0 0; padding: .6rem .75rem; border-radius: var(--border-radius); background: var(--color-bg); font-size: .8125rem; }
.coffee p { margin: 0; line-height: 1.5; }
.coffee svg { flex: none; position: relative; top: 3px; color: var(--color-primary-strong); }

.actions { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; margin-top: .9rem; }
.btn {
  display: inline-flex; align-items: center; gap: .4rem;
  padding: .5rem .9rem; min-height: 2.5rem;
  border: 1px solid var(--color-primary-strong); border-radius: var(--border-radius);
  background: var(--color-primary-strong); color: #fff;
  font: inherit; font-size: .8125rem; font-weight: 600; cursor: pointer; text-decoration: none;
}
.btn--ghost { background: var(--color-surface); color: var(--color-primary-strong); }
.btn:disabled { opacity: .6; cursor: default; }
.link { background: none; border: 0; padding: 0; color: var(--color-primary-strong); font: inherit; font-size: .8125rem; text-decoration: underline; cursor: pointer; }

.ask { margin-top: .75rem; display: grid; gap: .4rem; max-width: 40rem; }
.ask label { font-size: .8125rem; font-weight: 600; }
.ask__box { width: 100%; box-sizing: border-box; padding: .5rem .6rem; font: inherit; font-size: .875rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: var(--color-text); }
.ask__row { display: flex; gap: 1rem; align-items: center; }

.msg { font-size: .8125rem; margin: .6rem 0 0; }
.muted { color: var(--color-text-secondary); font-size: .8125rem; margin: 0; }
.libpick { border-top: 1px solid var(--color-border); padding-top: .75rem; font-size: .8125rem; }
.libpick__lead { margin: 0; }
.libpick__files { border: 0; padding: 0; margin: 0; display: grid; gap: .25rem; }
.libpick__files legend { font-weight: 600; padding: 0; margin-bottom: .25rem; }
.libpick__files label, .libpick__ok { display: flex; gap: .45rem; align-items: baseline; overflow-wrap: anywhere; }
.libpick__cat { display: flex; gap: .5rem; align-items: center; font-weight: 600; }
.libpick__cat select { padding: .35rem .5rem; font: inherit; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: var(--color-text); }
.msg--bad { color: #8a1f1f; }

.more { margin-top: .9rem; font-size: .8125rem; }
.more summary { cursor: pointer; color: var(--color-primary-strong); font-weight: 600; }
.answers { display: grid; grid-template-columns: minmax(10rem, 16rem) 1fr; gap: .35rem 1rem; margin: .75rem 0 0; }
.answers dt { color: var(--color-text-secondary); }
.answers dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 640px) {
  .answers { grid-template-columns: 1fr; }
  .answers dd { margin-bottom: .4rem; }
}
.log { margin: .9rem 0 0; padding-left: 1.1rem; display: grid; gap: .25rem; }
.log__when { color: var(--color-text-secondary); margin-right: .35rem; }

.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
</style>
