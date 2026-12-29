<script setup lang="ts">
/**
 * The page a volunteer photographer opens from their personal link. No
 * sign-in: the secret after `#` in the link is sent with every request (and
 * never to a server as part of a URL). Plain fetch, not apiFetch — there is no
 * staff session here.
 *
 * Their photos go to a review folder; nothing is posted from there. So this
 * page asks only what a reviewer needs, and says plainly what happens next.
 *
 * It also asks, once, how they would like to be credited (photoCredit.ts):
 * credit is what JC can offer a volunteer photographer, so they choose the
 * name and the links, or no credit at all, and can change it any time.
 */
import { ref, computed, onMounted } from 'vue';
import { Upload, X, RotateCcw, Film, ImageIcon, Loader2, CheckCircle, AlertTriangle, Camera } from 'lucide-vue-next';
import { CREDIT_NAME_MAX, displayUrl, type CreditChoice, type CreditLinkStatus } from '@/lib/photoCredit';
import { useDriveUploads, type UploadItem } from '@/composables/useDriveUploads';
import { SHOT_CATEGORIES, PHOTO_RULES } from '@/lib/photoLibrary';
import { VOLUNTEER_RECOGNIZABLE, VOLUNTEER_CHILDREN, MAX_FILES_PER_SEND, ABOUT_MAX } from '@/lib/volunteerUpload';

const secret = ref('');
const state = ref<'loading' | 'bad' | 'ready' | 'sent'>('loading');
const message = ref('');
const name = ref('');
const filesLeft = ref(0);

const categoryId = ref('');
const takenOn = ref(new Date().toLocaleDateString('en-CA'));
const about = ref('');
const recognizable = ref('');
const children = ref('');
const sending = ref(false);
const sendError = ref('');
const sentCount = ref(0);

// Credit: what is saved, and the form for changing it.
interface SavedCredit { choice: CreditChoice | null; name: string; url: string | null; instagram: string | null; linkStatus: CreditLinkStatus | null }
const credit = ref<SavedCredit | null>(null);
const editingCredit = ref(false);
const creditChoice = ref<CreditChoice | ''>('');
const creditName = ref('');
const creditUrl = ref('');
const creditIg = ref('');
const savingCredit = ref(false);
const creditError = ref('');
/** Expired or full links can still change their credit; a revoked one cannot. */
const creditOnly = ref(false);
const creditAnswered = computed(() => Boolean(credit.value?.choice));
const showCredit = computed(() => state.value === 'ready' || (state.value === 'bad' && creditOnly.value));

function editCredit() {
  const c = credit.value;
  creditChoice.value = c?.choice ?? '';
  creditName.value = c?.name ?? '';
  creditUrl.value = c?.url ? displayUrl(c.url) : '';
  creditIg.value = c?.instagram ? `@${c.instagram}` : '';
  creditError.value = '';
  editingCredit.value = true;
}

async function saveCredit() {
  if (!creditChoice.value) { creditError.value = 'Choose whether you would like to be credited.'; return; }
  savingCredit.value = true; creditError.value = '';
  try {
    const d = await call({ action: 'credit', choice: creditChoice.value, name: creditName.value, url: creditUrl.value, instagram: creditIg.value });
    credit.value = d.credit;
    editingCredit.value = false;
  } catch (e) {
    creditError.value = (e as Error).message;
  } finally {
    savingCredit.value = false;
  }
}

async function call(payload: Record<string, unknown>) {
  const res = await fetch('/.netlify/functions/volunteer-upload', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ t: secret.value, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
  return data;
}

const up = useDriveUploads(MAX_FILES_PER_SEND, async (file) => {
  const d = await call({ action: 'start', name: file.name, mime: file.type, size: file.size });
  filesLeft.value = Math.max(0, filesLeft.value - 1);
  return d.uploadUrl as string;
});

onMounted(async () => {
  secret.value = decodeURIComponent(location.hash.replace(/^#/, ''));
  if (!secret.value) { state.value = 'bad'; message.value = 'This page needs the full link you were sent. Check you copied all of it.'; return; }
  try {
    const d = await call({ action: 'hello' });
    name.value = d.name; filesLeft.value = d.filesLeft;
    credit.value = d.credit ?? null;
    if (!creditAnswered.value) editCredit();
    if (d.status !== 'active') {
      state.value = 'bad'; message.value = d.message;
      creditOnly.value = d.status !== 'revoked';
      return;
    }
    state.value = 'ready';
  } catch (e) {
    state.value = 'bad'; message.value = (e as Error).message;
  }
});

const chosen = computed(() => SHOT_CATEGORIES.find((c) => c.id === categoryId.value));
const today = new Date().toLocaleDateString('en-CA');
const canSend = computed(() =>
  !sending.value && !up.busy.value && up.refs.value.length > 0 && creditAnswered.value && !editingCredit.value &&
  categoryId.value && takenOn.value && recognizable.value && children.value,
);

function onFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  up.add(input.files);
  input.value = '';
}

async function send() {
  if (!canSend.value) return;
  sending.value = true; sendError.value = '';
  try {
    await call({
      action: 'submit', files: up.refs.value, category: categoryId.value, takenOn: takenOn.value,
      about: about.value, recognizable: recognizable.value, children: children.value,
    });
    sentCount.value = up.refs.value.length;
    up.clear();
    state.value = 'sent';
  } catch (e) {
    sendError.value = (e as Error).message;
  } finally {
    sending.value = false;
  }
}

function another() {
  about.value = ''; recognizable.value = ''; children.value = ''; sendError.value = '';
  state.value = 'ready';
}

const pct = (i: UploadItem) => (i.size ? Math.round((i.sent / i.size) * 100) : 0);
const size = (n: number) => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const isVideo = (i: UploadItem) => i.mime.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(i.name);
</script>

<template>
  <main class="vol">
    <header class="vol__head">
      <p class="vol__org">The Joseph Center</p>
      <h1 class="vol__title">Send your photos</h1>
    </header>

    <p v-if="state === 'loading'" class="vol__muted">Checking your link…</p>

    <div v-else-if="state === 'bad'" class="vol__box vol__box--bad" role="alert">
      <AlertTriangle :size="18" aria-hidden="true" />
      <p>{{ message }}</p>
    </div>

    <div v-else-if="state === 'sent'" class="vol__done">
      <CheckCircle :size="36" class="vol__ok" aria-hidden="true" />
      <h2>Thank you, {{ name }}!</h2>
      <p>We have your {{ sentCount }} file{{ sentCount === 1 ? '' : 's' }}. Someone on our team will look through them before any are used.</p>
      <button class="btn" @click="another">Send more</button>
    </div>

    <template v-else>
      <p class="vol__lead">
        Hi {{ name }} — thank you for taking photos for us. Send them here, a few at a time or all at once.
        Our team looks at everything before anything is posted.
      </p>
    </template>

    <section v-if="showCredit" class="credit" aria-labelledby="credit-title">
      <h2 id="credit-title" class="credit__title"><Camera :size="16" aria-hidden="true" /> How should we credit you?</h2>
      <template v-if="!editingCredit && credit?.choice">
        <p v-if="credit.choice === 'none'" class="credit__now">We won't credit you by name. <button class="link" @click="editCredit">Change</button></p>
        <p v-else class="credit__now">
          We'll credit you as <strong>{{ credit.name }}</strong><template v-if="credit.url"> · {{ displayUrl(credit.url) }}</template><template v-if="credit.instagram"> · @{{ credit.instagram }}</template>.
          <span v-if="credit.linkStatus === 'pending'" class="vol__muted"> Our team checks links before we use them.</span>
          <span v-else-if="credit.linkStatus === 'rejected'" class="vol__muted"> We can't use that link, so we'll credit your name.</span>
          <button class="link" @click="editCredit">Change</button>
        </p>
      </template>
      <template v-else>
        <p class="credit__lead">
          When we post one of your photos, we'll credit you in the caption, and can link to your other work.
          You can change this any time.
        </p>
        <fieldset class="field">
          <legend class="sr">Credit</legend>
          <label class="choice"><input v-model="creditChoice" type="radio" name="credit" value="credit" /> Yes, credit me</label>
          <label class="choice"><input v-model="creditChoice" type="radio" name="credit" value="none" /> Please don't credit me</label>
        </fieldset>
        <template v-if="creditChoice === 'credit'">
          <label class="field">
            <span class="field__label">Name to credit</span>
            <input v-model="creditName" class="input" :maxlength="CREDIT_NAME_MAX" autocomplete="name" placeholder="e.g. your name, or your studio's" />
          </label>
          <label class="field">
            <span class="field__label">Your website or portfolio <small>(optional)</small></span>
            <input v-model="creditUrl" class="input" inputmode="url" autocomplete="url" autocapitalize="off" placeholder="e.g. yourname.com" />
          </label>
          <label class="field">
            <span class="field__label">Your Instagram <small>(optional)</small></span>
            <input v-model="creditIg" class="input" autocapitalize="off" placeholder="@yourhandle" />
          </label>
          <p class="vol__hint">On Instagram we tag your handle, because links in captions don't work there. Our team checks links before we use them.</p>
        </template>
        <div class="send">
          <button class="btn" :disabled="savingCredit || !creditChoice" @click="saveCredit">
            <Loader2 v-if="savingCredit" :size="16" class="spin" aria-hidden="true" /> Save
          </button>
          <button v-if="credit?.choice" class="btn btn--ghost" @click="editingCredit = false">Cancel</button>
        </div>
        <p v-if="creditError" class="vol__err" role="alert">{{ creditError }}</p>
      </template>
    </section>

    <template v-if="state === 'ready'">
      <details class="vol__rules">
        <summary>The photo rules (a quick reminder)</summary>
        <ul><li v-for="r in PHOTO_RULES" :key="r">{{ r }}</li></ul>
      </details>

      <label class="field">
        <span class="field__label">What are they of?</span>
        <select v-model="categoryId" class="input">
          <option value="" disabled>Choose one…</option>
          <option v-for="c in SHOT_CATEGORIES" :key="c.id" :value="c.id">{{ c.folder }}</option>
        </select>
      </label>
      <p v-if="chosen?.caution" class="caution"><AlertTriangle :size="14" aria-hidden="true" /> {{ chosen.caution }}</p>
      <p class="vol__hint">Photos of more than one program? Send each program separately.</p>

      <label class="field">
        <span class="field__label">When were they taken?</span>
        <input v-model="takenOn" type="date" class="input input--date" :max="today" />
      </label>

      <label class="field">
        <span class="field__label">What was happening? <small>(optional)</small></span>
        <textarea v-model="about" class="input" rows="2" :maxlength="ABOUT_MAX" placeholder="e.g. Volunteers sorting Angel Tree gifts in the back room" />
      </label>

      <fieldset class="field">
        <legend class="field__label">Can anyone be recognized in them?</legend>
        <label v-for="o in VOLUNTEER_RECOGNIZABLE" :key="o.value" class="choice">
          <input v-model="recognizable" type="radio" name="recognizable" :value="o.value" /> {{ o.label }}
        </label>
      </fieldset>

      <fieldset class="field">
        <legend class="field__label">Are there children in any of them?</legend>
        <label v-for="o in VOLUNTEER_CHILDREN" :key="o.value" class="choice">
          <input v-model="children" type="radio" name="children" :value="o.value" /> {{ o.label }}
        </label>
      </fieldset>

      <div class="field">
        <label class="btn btn--ghost pick">
          <Upload :size="16" aria-hidden="true" /> Choose photos or video
          <input type="file" accept="image/*,video/*" multiple class="sr" @change="onFiles" />
        </label>
        <p class="vol__hint">Full size is best. Up to {{ MAX_FILES_PER_SEND }} at a time; your link allows {{ filesLeft }} more.</p>
      </div>

      <ul v-if="up.items.value.length" class="files">
        <li v-for="it in up.items.value" :key="it.key" class="file">
          <img v-if="it.preview" :src="it.preview" alt="" class="file__thumb" />
          <span v-else class="file__thumb"><Film v-if="isVideo(it)" :size="18" /><ImageIcon v-else :size="18" /></span>
          <span class="file__name">{{ it.name }} <small>{{ size(it.size) }}</small></span>
          <span v-if="it.state === 'uploading' || it.state === 'waiting'" class="file__bar" :aria-label="`${pct(it)}% uploaded`"><span :style="{ width: `${pct(it)}%` }" /></span>
          <span v-else-if="it.state === 'failed'" class="file__err">{{ it.error }}</span>
          <span v-else class="file__ok">Uploaded</span>
          <button v-if="it.state === 'failed'" class="icon-btn" :aria-label="`Try ${it.name} again`" @click="up.retry(it)"><RotateCcw :size="16" /></button>
          <button class="icon-btn" :aria-label="`Remove ${it.name}`" @click="up.remove(it)"><X :size="16" /></button>
        </li>
      </ul>

      <p v-if="!creditAnswered || editingCredit" class="vol__muted">Save how you'd like to be credited (above) before sending.</p>
      <div class="send">
        <button class="btn" :disabled="!canSend" @click="send">
          <Loader2 v-if="sending" :size="16" class="spin" aria-hidden="true" />
          Send {{ up.refs.value.length || '' }} to The Joseph Center
        </button>
        <span v-if="up.busy.value" class="vol__muted">Waiting for uploads to finish…</span>
      </div>
      <p v-if="sendError" class="vol__err" role="alert">{{ sendError }}</p>
      <p class="vol__muted vol__foot">Questions? Call (970) 245-4672.</p>
    </template>
  </main>
</template>

<style scoped>
.vol { max-width: 36rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; font-size: 1rem; line-height: 1.55; }
.vol__head { margin-bottom: 1.25rem; }
.vol__org { font-size: .75rem; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--color-primary-strong, #1b4d4a); margin: 0; }
.vol__title { font-size: 1.6rem; margin: .2rem 0 0; }
.vol__lead { margin: 0 0 1rem; }
.vol__muted { color: var(--color-text-secondary, #5c5c5c); font-size: .875rem; }
.vol__hint { color: var(--color-text-secondary, #5c5c5c); font-size: .8125rem; margin: -.6rem 0 1.1rem; }
.vol__err { color: #8a1f1f; font-weight: 600; }
.vol__foot { margin-top: 2rem; }
.vol__box { display: flex; gap: .6rem; align-items: flex-start; padding: 1rem; border-radius: .5rem; }
.vol__box p { margin: 0; }
.vol__box--bad { background: #fde8e8; color: #8a1f1f; }
.vol__rules { margin: 0 0 1.25rem; font-size: .9rem; }
.vol__rules summary { cursor: pointer; font-weight: 600; color: var(--color-primary-strong, #1b4d4a); }
.vol__rules ul { padding-left: 1.2rem; margin: .5rem 0 0; }
.vol__done { text-align: center; padding: 2rem 0; }
.vol__ok { color: var(--color-primary-strong, #1b4d4a); }

.field { border: 0; padding: 0; margin: 0 0 1.1rem; min-width: 0; display: grid; gap: .4rem; }
.field__label { font-weight: 600; padding: 0; }
.field__label small { font-weight: 400; color: var(--color-text-secondary, #5c5c5c); }
.input { box-sizing: border-box; width: 100%; padding: .65rem .75rem; font: inherit; border: 1px solid var(--color-border, #ddd6c6); border-radius: .5rem; background: var(--color-surface, #fff); color: var(--color-text, #262626); }
.input--date { max-width: 12rem; }
.choice { display: flex; gap: .55rem; align-items: baseline; cursor: pointer; padding: .15rem 0; }
.caution { display: flex; gap: .4rem; align-items: baseline; color: #8a4a1f; font-size: .875rem; margin: -.4rem 0 1rem; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.pick { width: fit-content; cursor: pointer; }
.credit { border: 1px solid var(--color-border, #ddd6c6); border-radius: .75rem; padding: 1rem 1.1rem .4rem; margin: 0 0 1.5rem; background: var(--color-surface, #fff); }
.credit__title { display: flex; gap: .45rem; align-items: center; font-size: 1rem; margin: 0 0 .5rem; }
.credit__lead { margin: 0 0 .8rem; font-size: .9375rem; }
.credit__now { margin: 0 0 .7rem; overflow-wrap: anywhere; }
.credit__now .link { margin-left: .4rem; }
.credit .send { margin-bottom: .8rem; }
.link { background: none; border: 0; padding: 0; font: inherit; color: var(--color-primary-strong, #1b4d4a); text-decoration: underline; cursor: pointer; }

.files { list-style: none; padding: 0; margin: 0 0 1.25rem; display: grid; gap: .45rem; }
.file { display: grid; grid-template-columns: 2.75rem 1fr auto auto; gap: .6rem; align-items: center; font-size: .875rem; }
.file__thumb { width: 2.75rem; height: 2.75rem; object-fit: cover; border-radius: 4px; background: var(--color-bg, #f5f1e8); display: grid; place-items: center; }
.file__name { overflow-wrap: anywhere; }
.file__name small { color: var(--color-text-secondary, #5c5c5c); margin-left: .3rem; }
.file__bar, .file__err, .file__ok { grid-column: 2; }
.file__bar { height: .4rem; background: var(--color-bg, #f5f1e8); border-radius: 999px; overflow: hidden; }
.file__bar span { display: block; height: 100%; background: var(--color-primary-strong, #1b4d4a); }
.file__err { color: #8a1f1f; }
.file__ok { color: var(--color-primary-strong, #1b4d4a); }
.icon-btn { background: none; border: 0; padding: .35rem; cursor: pointer; color: var(--color-text-secondary, #5c5c5c); }

.send { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; }
.btn {
  display: inline-flex; align-items: center; gap: .45rem; padding: .75rem 1.25rem; min-height: 2.75rem;
  border: 1px solid var(--color-primary-strong, #1b4d4a); border-radius: .5rem;
  background: var(--color-primary-strong, #1b4d4a); color: #fff; font: inherit; font-weight: 600; cursor: pointer;
}
.btn--ghost { background: var(--color-surface, #fff); color: var(--color-primary-strong, #1b4d4a); }
.btn:disabled { opacity: .6; cursor: default; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
</style>
