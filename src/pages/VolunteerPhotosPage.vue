<script setup lang="ts">
/**
 * Volunteer photographers, from the content team's side: personal upload
 * links, and the sends waiting for review. Reviewing asks the photo library's
 * own consent questions — what a volunteer said is context, not clearance.
 */
import { ref, computed, onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { FolderOpen, Copy, Check, AlertTriangle, Loader2 } from 'lucide-vue-next';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { apiFetch } from '@/lib/api';
import { SHOT_CATEGORIES, RECOGNIZABLE_OPTIONS, CHILDREN_OPTIONS, libraryConsent } from '@/lib/photoLibrary';
import { displayUrl, type PhotoCredit } from '@/lib/photoCredit';

interface Link {
  id: number; name: string; email: string | null; createdBy: string; createdAt: number; expiresAt: number;
  usedFiles: number; maxFiles: number; sends: number; lastUsedAt: number | null;
  status: 'active' | 'expired' | 'revoked' | 'full';
  credit: PhotoCredit & { summary: string };
}
interface Batch {
  id: number; volunteer: string; volunteerEmail: string | null; submittedAt: number; takenOn: string | null;
  category: string | null; about: string | null; recognizable: string; children: string; childrenYes: boolean;
  state: string; fileCount: number; folderUrl: string | null; note: string | null;
  reviewedBy: string | null; reviewedAt: number | null; acceptedCount: number | null;
}
interface ReviewFile { id: string; name: string; mimeType: string; keep: boolean }

const loading = ref(true);
const error = ref('');
const links = ref<Link[]>([]);
const batches = ref<Batch[]>([]);
const days = ref<number[]>([30, 60, 90]);

const waiting = computed(() => batches.value.filter((b) => ['review', 'failed', 'filing', 'reviewing'].includes(b.state)));
const done = computed(() => batches.value.filter((b) => !['review', 'failed', 'filing', 'reviewing'].includes(b.state)));

const when = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const who = (e: string | null) => (e ? e.split('@')[0] : 'someone');
const catName = (id: string | null) => SHOT_CATEGORIES.find((c) => c.id === id)?.folder ?? 'Not given';
const STATUS: Record<Link['status'], string> = { active: 'Active', expired: 'Expired', revoked: 'Turned off', full: 'Used up' };

async function load() {
  loading.value = true; error.value = '';
  try {
    const res = await apiFetch('/.netlify/functions/volunteer-links');
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    links.value = d.links; batches.value = d.batches; days.value = d.days; newDays.value = d.defaultDays;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load.';
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// ─── A new link ───────────────────────────────────────────────────────────
const newName = ref('');
const newEmail = ref('');
const newDays = ref(60);
const creating = ref(false);
const created = ref<{ name: string; url: string; days: number } | null>(null);
const createError = ref('');
const copied = ref(false);

async function createLink() {
  creating.value = true; createError.value = ''; created.value = null; copied.value = false;
  try {
    const res = await apiFetch('/.netlify/functions/volunteer-links', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create', name: newName.value, email: newEmail.value, days: newDays.value }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    created.value = { name: newName.value.trim(), url: d.url, days: d.days };
    newName.value = ''; newEmail.value = '';
    await load();
  } catch (e) {
    createError.value = e instanceof Error ? e.message : 'Could not create the link.';
  } finally {
    creating.value = false;
  }
}

async function copyLink() {
  if (!created.value) return;
  await navigator.clipboard.writeText(created.value.url);
  copied.value = true;
}

async function revoke(l: Link) {
  if (!confirm(`Turn off ${l.name}'s link? It stops working straight away. Photos already sent are kept.`)) return;
  const res = await apiFetch('/.netlify/functions/volunteer-links', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'revoke', id: l.id }),
  });
  if (!res.ok) error.value = (await res.json().catch(() => ({}))).error || 'Could not turn it off.';
  await load();
}

// A photographer's website/handle goes out under JC's name: one look before first use.
async function reviewCreditLink(l: Link, decision: 'approve' | 'reject') {
  if (decision === 'reject' && !confirm(`Don't use ${l.credit.name}'s link? Their photos will be credited by name only. If they change the link, it comes back here.`)) return;
  const res = await apiFetch('/.netlify/functions/volunteer-links', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'credit-link', id: l.id, decision }),
  });
  if (!res.ok) error.value = (await res.json().catch(() => ({}))).error || 'Could not save that.';
  await load();
}
const creditWaiting = computed(() => links.value.filter((l) => l.credit?.choice === 'credit' && l.credit.linkStatus === 'pending'));

// ─── Reviewing a send ─────────────────────────────────────────────────────
const open = ref<{ id: number; files: ReviewFile[]; loading: boolean; category: string; recognizable: string; children: string; note: string; error: string; busy: boolean } | null>(null);
const messages = ref<Record<number, string>>({});

async function startReview(b: Batch) {
  open.value = { id: b.id, files: [], loading: true, category: b.category ?? '', recognizable: '', children: b.childrenYes ? '' : 'none', note: '', error: '', busy: false };
  try {
    const res = await apiFetch(`/.netlify/functions/volunteer-links?batch=${b.id}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    if (open.value?.id === b.id) open.value.files = (d.files as Omit<ReviewFile, 'keep'>[]).map((f) => ({ ...f, keep: true }));
  } catch (e) {
    if (open.value?.id === b.id) open.value.error = e instanceof Error ? e.message : 'Could not load the files.';
  } finally {
    if (open.value?.id === b.id) open.value.loading = false;
  }
}

const reviewConsent = computed(() => (open.value?.recognizable && open.value.children ? libraryConsent(open.value.recognizable, open.value.children) : null));

async function decide(b: Batch, action: 'accept' | 'reject') {
  const o = open.value;
  if (!o || o.id !== b.id) return;
  if (action === 'reject' && !o.note.trim()) { o.error = 'Say why, for the record, then reject.'; return; }
  o.busy = true; o.error = '';
  try {
    const res = await apiFetch('/.netlify/functions/volunteer-links', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action, batchId: b.id, note: o.note, category: o.category, recognizable: o.recognizable, children: o.children,
        fileIds: o.files.filter((f) => f.keep).map((f) => f.id),
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    messages.value[b.id] = action === 'accept' ? `Added ${d.added} to ${d.category}.` : 'Rejected; the files are in the shared drive’s trash for 30 days.';
    open.value = null;
    await load();
  } catch (e) {
    o.error = e instanceof Error ? e.message : 'Could not save.';
  } finally {
    o.busy = false;
  }
}
</script>

<template>
  <DashboardLayout page-title="Volunteer photos">
    <p class="crumb"><RouterLink to="/library">← Photo library</RouterLink></p>
    <p v-if="loading" class="state">Loading…</p>
    <p v-else-if="error" class="state state--err" role="alert">{{ error }}</p>

    <template v-else>
      <!-- Waiting -->
      <section class="block">
        <h2 class="block__title">Waiting for review <span v-if="waiting.length" class="count">{{ waiting.length }}</span></h2>
        <p class="block__hint">
          Volunteers' photos land in <em>Volunteer uploads — review first</em> in the shared drive, outside the library.
          Keep the good ones and they move into the library, renamed. Anything not kept goes to the shared drive's trash (recoverable for 30 days).
        </p>
        <p v-if="!waiting.length" class="state">Nothing waiting.</p>

        <article v-for="b in waiting" :key="b.id" class="widget card">
          <header class="card__head">
            <h3 class="card__title">{{ b.fileCount }} file{{ b.fileCount === 1 ? '' : 's' }} from {{ b.volunteer }} · {{ catName(b.category) }}</h3>
            <a v-if="b.folderUrl" class="btn btn--ghost" :href="b.folderUrl" target="_blank" rel="noopener"><FolderOpen :size="16" aria-hidden="true" /> Open folder</a>
          </header>
          <p class="meta">Sent {{ when(b.submittedAt) }}<template v-if="b.takenOn"> · taken {{ b.takenOn }}</template> · send #{{ b.id }}</p>
          <p v-if="b.about" class="about">“{{ b.about }}”</p>
          <p class="said"><strong>They said:</strong> {{ b.recognizable }}. {{ b.children }}.</p>
          <p v-if="b.state === 'failed'" class="flag flag--bad"><AlertTriangle :size="14" /> Filing failed: {{ b.note }}. The files are safe in Incoming uploads.</p>
          <p v-else-if="b.state === 'reviewing'" class="flag">{{ who(b.reviewedBy) }} is reviewing this right now.</p>
          <p v-else-if="b.state === 'filing'" class="flag">Still being filed. Reload in a minute.</p>

          <button v-if="b.state === 'review' && open?.id !== b.id" class="btn" @click="startReview(b)">Review</button>
          <p v-if="messages[b.id]" class="msg">{{ messages[b.id] }}</p>

          <div v-if="open?.id === b.id" class="review">
            <p v-if="open.loading" class="state">Loading the files…</p>
            <template v-else>
              <fieldset v-if="open.files.length" class="review__files">
                <legend>Which to keep? (open the folder to look)</legend>
                <label v-for="f in open.files" :key="f.id"><input v-model="f.keep" type="checkbox" /> {{ f.name }}</label>
              </fieldset>
              <label class="review__row">Into
                <select v-model="open.category" class="input">
                  <option value="" disabled>Choose…</option>
                  <option v-for="c in SHOT_CATEGORIES" :key="c.id" :value="c.id">{{ c.folder }}</option>
                </select>
              </label>
              <fieldset class="review__q">
                <legend>Can anyone be recognized in the ones you're keeping?</legend>
                <label v-for="o in RECOGNIZABLE_OPTIONS" :key="o.value"><input v-model="open.recognizable" type="radio" :name="`r${b.id}`" :value="o.value" /> {{ o.label }}</label>
              </fieldset>
              <fieldset class="review__q">
                <legend>Any children in them?</legend>
                <label v-for="o in CHILDREN_OPTIONS" :key="o.value"><input v-model="open.children" type="radio" :name="`c${b.id}`" :value="o.value" /> {{ o.label }}</label>
              </fieldset>
              <p v-if="reviewConsent && !reviewConsent.ok" class="flag flag--bad">{{ reviewConsent.reason }}</p>
              <label class="review__row review__row--col">Note <small>(needed to reject)</small>
                <input v-model="open.note" class="input" maxlength="500" placeholder="e.g. Blurry, or nobody could confirm releases" />
              </label>
              <p v-if="open.error" class="flag flag--bad" role="alert">{{ open.error }}</p>
              <div class="review__go">
                <button class="btn" :disabled="open.busy || !open.category || reviewConsent?.ok !== true || !open.files.some((f) => f.keep)" @click="decide(b, 'accept')">
                  <Loader2 v-if="open.busy" :size="16" class="spin" aria-hidden="true" />
                  Keep {{ open.files.filter((f) => f.keep).length }}, trash {{ open.files.filter((f) => !f.keep).length }}
                </button>
                <button class="btn btn--ghost" :disabled="open.busy" @click="decide(b, 'reject')">Reject all</button>
                <button class="link" @click="open = null">Cancel</button>
              </div>
            </template>
          </div>
        </article>
      </section>

      <!-- Links -->
      <section class="block">
        <h2 class="block__title">Photographer links</h2>
        <p v-if="creditWaiting.length" class="flag" role="status">
          {{ creditWaiting.length }} photographer link{{ creditWaiting.length === 1 ? '' : 's' }} to check before use — open {{ creditWaiting.length === 1 ? 'it' : 'them' }} below, then Approve or Don't use.
        </p>
        <p class="block__hint">
          Each volunteer gets their own link to a simple upload page — no sign-in. Send it to them yourself.
          A link can only send photos for review; it cannot see anything. It stops at its expiry, after 200 files, or when turned off.
        </p>
        <form class="widget newlink" @submit.prevent="createLink">
          <label>Name <input v-model="newName" class="input" maxlength="80" required placeholder="Sam Ortiz" /></label>
          <label>Email <small>(optional, so replies reach them)</small> <input v-model="newEmail" class="input" type="email" maxlength="200" /></label>
          <label>Works for
            <select v-model.number="newDays" class="input"><option v-for="d in days" :key="d" :value="d">{{ d }} days</option></select>
          </label>
          <button class="btn" type="submit" :disabled="creating || !newName.trim()">Create link</button>
          <p v-if="createError" class="flag flag--bad">{{ createError }}</p>
        </form>

        <div v-if="created" class="widget created" role="status">
          <p><strong>{{ created.name }}'s link</strong> — works for {{ created.days }} days. <strong>Copy it now:</strong> it is not shown again. If it's lost, make a new one and turn this one off.</p>
          <code class="created__url">{{ created.url }}</code>
          <button class="btn" @click="copyLink"><Check v-if="copied" :size="16" /><Copy v-else :size="16" /> {{ copied ? 'Copied' : 'Copy link' }}</button>
        </div>

        <div v-if="links.length" class="tablewrap">
          <table class="tbl">
            <thead><tr><th>Photographer</th><th>Credit</th><th>Status</th><th>Files</th><th>Sends</th><th>Expires</th><th>Made by</th><th></th></tr></thead>
            <tbody>
              <tr v-for="l in links" :key="l.id" :class="{ dim: l.status !== 'active' }">
                <td>{{ l.name }}<span v-if="l.email" class="sub">{{ l.email }}</span></td>
                <td class="credit">
                  <template v-if="!l.credit?.choice"><span class="sub">Not answered yet</span></template>
                  <template v-else-if="l.credit.choice === 'none'">No credit, as asked</template>
                  <template v-else>
                    {{ l.credit.name }}
                    <a v-if="l.credit.url" class="sub" :href="l.credit.url" target="_blank" rel="noopener noreferrer nofollow">{{ displayUrl(l.credit.url) }}</a>
                    <a v-if="l.credit.instagram" class="sub" :href="`https://www.instagram.com/${l.credit.instagram}/`" target="_blank" rel="noopener noreferrer nofollow">@{{ l.credit.instagram }}</a>
                    <span v-if="l.credit.linkStatus === 'pending'" class="credit__act">
                      <span class="flag">Link waiting</span>
                      <button class="link" @click="reviewCreditLink(l, 'approve')">Approve</button>
                      <button class="link" @click="reviewCreditLink(l, 'reject')">Don't use</button>
                    </span>
                    <span v-else-if="l.credit.linkStatus === 'rejected'" class="sub">Link not used · <button class="link" @click="reviewCreditLink(l, 'approve')">Approve after all</button></span>
                  </template>
                </td>
                <td>{{ STATUS[l.status] }}</td>
                <td>{{ l.usedFiles }} / {{ l.maxFiles }}</td>
                <td>{{ l.sends }}</td>
                <td>{{ when(l.expiresAt) }}</td>
                <td>{{ who(l.createdBy) }}</td>
                <td><button v-if="l.status === 'active'" class="link" @click="revoke(l)">Turn off</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Recently reviewed -->
      <section v-if="done.length" class="block">
        <h2 class="block__title">Reviewed in the last 30 days</h2>
        <ul class="donelist">
          <li v-for="b in done" :key="b.id">
            #{{ b.id }} · {{ b.volunteer }} · {{ catName(b.category) }} —
            <template v-if="b.state === 'accepted'">kept {{ b.acceptedCount }} of {{ b.fileCount }}</template>
            <template v-else>rejected<template v-if="b.note">: “{{ b.note }}”</template></template>
            · {{ who(b.reviewedBy) }}, {{ b.reviewedAt ? when(b.reviewedAt) : '' }}
          </li>
        </ul>
      </section>
    </template>
  </DashboardLayout>
</template>

<style scoped>
.credit .sub { display: block; }
.credit__act { display: flex; flex-wrap: wrap; gap: .25rem .6rem; align-items: center; margin-top: .25rem; }
.crumb { margin: 0 0 1rem; font-size: .8125rem; }
.state { color: var(--color-text-secondary); font-size: .875rem; }
.state--err { color: #8a1f1f; }
.block { margin-bottom: 2rem; max-width: 56rem; }
.block__title { font-size: 1.05rem; margin: 0 0 .25rem; display: flex; gap: .5rem; align-items: center; }
.block__hint { font-size: .8125rem; color: var(--color-text-secondary); margin: 0 0 1rem; max-width: 75ch; line-height: 1.5; }
.count { font-size: .75rem; background: var(--color-primary-strong); color: #fff; border-radius: 999px; padding: .05rem .5rem; }

.card { margin-bottom: 1rem; }
.card__head { display: flex; justify-content: space-between; gap: .75rem; align-items: center; flex-wrap: wrap; }
.card__title { font-size: 1rem; margin: 0; }
.meta { font-size: .8125rem; color: var(--color-text-secondary); margin: .35rem 0 0; }
.about { margin: .5rem 0 0; font-size: .875rem; white-space: pre-wrap; }
.said { margin: .5rem 0 .75rem; font-size: .8125rem; }
.flag { font-size: .8125rem; margin: .5rem 0; display: flex; gap: .4rem; align-items: baseline; color: var(--color-text-secondary); }
.flag--bad { color: #8a1f1f; font-weight: 600; }
.msg { font-size: .8125rem; margin: .5rem 0 0; }

.review { border-top: 1px solid var(--color-border); margin-top: .75rem; padding-top: .75rem; display: grid; gap: .8rem; font-size: .875rem; }
.review__files, .review__q { border: 0; padding: 0; margin: 0; display: grid; gap: .25rem; }
.review__files legend, .review__q legend { font-weight: 600; padding: 0; margin-bottom: .25rem; }
.review__files label, .review__q label { display: flex; gap: .45rem; align-items: baseline; overflow-wrap: anywhere; }
.review__row { display: flex; gap: .5rem; align-items: center; font-weight: 600; }
.review__row--col { flex-direction: column; align-items: stretch; gap: .3rem; max-width: 30rem; }
.review__row small { font-weight: 400; color: var(--color-text-secondary); }
.review__go { display: flex; gap: .75rem; align-items: center; flex-wrap: wrap; }

.newlink { display: flex; flex-wrap: wrap; gap: .75rem; align-items: end; margin-bottom: 1rem; }
.newlink label { display: flex; flex-direction: column; gap: .25rem; font-size: .8125rem; font-weight: 600; }
.newlink small { font-weight: 400; color: var(--color-text-secondary); }
.created { margin-bottom: 1rem; display: grid; gap: .6rem; justify-items: start; font-size: .875rem; }
.created p { margin: 0; }
.created__url { display: block; max-width: 100%; overflow-wrap: anywhere; font-size: .8125rem; background: var(--color-bg); padding: .5rem .6rem; border-radius: var(--border-radius); }

.input { padding: .45rem .55rem; font: inherit; font-size: .8125rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: var(--color-text); }
.tablewrap { overflow-x: auto; }
.tbl { width: 100%; border-collapse: collapse; font-size: .8125rem; }
.tbl th { text-align: left; font-size: .65rem; letter-spacing: .05em; text-transform: uppercase; color: var(--color-text-secondary); padding: .4rem .5rem; border-bottom: 1px solid var(--color-border); white-space: nowrap; }
.tbl td { padding: .5rem; border-bottom: 1px solid var(--color-border); vertical-align: top; }
.tbl .sub { display: block; color: var(--color-text-secondary); font-size: .75rem; }
.dim { opacity: .55; }
.donelist { font-size: .8125rem; padding-left: 1.1rem; line-height: 1.6; margin: 0; }

.btn {
  display: inline-flex; align-items: center; gap: .4rem; padding: .5rem .9rem; min-height: 2.5rem;
  border: 1px solid var(--color-primary-strong); border-radius: var(--border-radius);
  background: var(--color-primary-strong); color: #fff; font: inherit; font-size: .8125rem; font-weight: 600; cursor: pointer; text-decoration: none; width: fit-content;
}
.btn--ghost { background: var(--color-surface); color: var(--color-primary-strong); }
.btn:disabled { opacity: .6; cursor: default; }
.link { background: none; border: 0; padding: 0; color: var(--color-primary-strong); font: inherit; font-size: .8125rem; text-decoration: underline; cursor: pointer; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } }
</style>
