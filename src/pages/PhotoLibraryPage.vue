<script setup lang="ts">
/**
 * The "use any time" photo library: what it holds against the shot list's
 * targets, and a way to add to it with the consent a year of reuse needs.
 * Rules live in photoLibrary.ts; the folders are in the shared drive, where
 * Metricool picks from them.
 */
import { ref, computed, onMounted } from 'vue';
import { RouterLink } from 'vue-router';
import { FolderOpen, Upload, X, RotateCcw, Film, ImageIcon, Loader2, AlertTriangle, Camera, Copy, Check } from 'lucide-vue-next';
import type { CreditLines } from '@/lib/photoCredit';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { apiFetch } from '@/lib/api';
import { useDriveUploads, type UploadItem } from '@/composables/useDriveUploads';
import { RECOGNIZABLE_OPTIONS, CHILDREN_OPTIONS, libraryConsent, totals } from '@/lib/photoLibrary';

interface Category {
  id: string; folder: string; shots: string[]; caution: string | null;
  target: { photos: number; clips: number }; have: { photos: number; clips: number };
  folderUrl: string; recent: { name: string; at: string }[];
  volunteer?: { name: string; credit: { summary: string; lines: CreditLines | null } | null }[];
}

// ─── Volunteer photo credits ─────────────────────────────────────────────
// Found by file name, because that is what Drive and Metricool's picker show.
const creditQuery = ref('');
const volunteerPhotos = computed(() => categories.value.flatMap((c) => (c.volunteer ?? []).map((v) => ({ ...v, folder: c.folder }))));
const creditMatches = computed(() => {
  const q = creditQuery.value.trim().toLowerCase();
  const list = q ? volunteerPhotos.value.filter((v) => v.name.toLowerCase().includes(q)) : volunteerPhotos.value;
  return list.slice(0, 12);
});
const copiedLine = ref('');
async function copyLine(text: string) {
  await navigator.clipboard.writeText(text).catch(() => {});
  copiedLine.value = text;
  setTimeout(() => { if (copiedLine.value === text) copiedLine.value = ''; }, 1800);
}

const loading = ref(true);
const error = ref('');
const categories = ref<Category[]>([]);
const rootUrl = ref('');
const volunteerWaiting = ref(0);

const pick = ref('');
const recognizable = ref('');
const children = ref('');
const saving = ref(false);
const result = ref<{ text: string; url?: string; bad: boolean } | null>(null);

const up = useDriveUploads(50);
const target = totals();

const have = computed(() => categories.value.reduce(
  (t, c) => ({ photos: t.photos + c.have.photos, clips: t.clips + c.have.clips }), { photos: 0, clips: 0 },
));
const consent = computed(() => (recognizable.value && children.value ? libraryConsent(recognizable.value, children.value) : null));
const chosen = computed(() => categories.value.find((c) => c.id === pick.value));
const canAdd = computed(() =>
  Boolean(chosen.value) && consent.value?.ok === true && up.refs.value.length > 0 && !up.busy.value && !saving.value,
);

const pct = (n: number, of: number) => (of ? Math.min(100, Math.round((n / of) * 100)) : 0);
const size = (n: number) => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const isVideo = (i: UploadItem) => i.mime.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(i.name);
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

async function load() {
  loading.value = true; error.value = '';
  try {
    const res = await apiFetch('/.netlify/functions/photo-library');
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    categories.value = d.categories; rootUrl.value = d.rootUrl; volunteerWaiting.value = d.volunteerWaiting ?? 0;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load the library.';
  } finally {
    loading.value = false;
  }
}
onMounted(load);

function onFiles(e: Event) {
  const input = e.target as HTMLInputElement;
  up.add(input.files);
  input.value = '';
  result.value = null;
}

async function addToLibrary() {
  if (!canAdd.value) return;
  saving.value = true; result.value = null;
  try {
    const res = await apiFetch('/.netlify/functions/photo-library', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add', category: pick.value, files: up.refs.value,
        recognizable: recognizable.value, children: children.value,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    result.value = { text: `Added ${d.added} to ${chosen.value!.folder}.`, url: d.folderUrl, bad: false };
    up.clear();
    recognizable.value = ''; children.value = '';
    await load();
  } catch (e) {
    result.value = { text: e instanceof Error ? e.message : 'Could not add them.', bad: true };
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <DashboardLayout page-title="Photo library">
    <div class="widget head">
      <div>
        <p class="head__lead">
          Photos and video to post any time.
          <template v-if="!loading && !error">
            <strong>{{ have.photos }}</strong> of {{ target.photos }} photos ·
            <strong>{{ have.clips }}</strong> of {{ target.clips }} clips.
          </template>
        </p>
        <p class="head__sub">
          The fallback when no story came in for a slot. Each category below is a folder in the shared drive's
          <em>Library — use any time</em>, which Metricool can pick from. Targets come from the volunteer photo shot list.
          Files added here are counted; files dropped into the folders by hand in Drive still work in Metricool but are not counted.
          Stories cleared to post can be copied in from the <RouterLink to="/story/queue">Story queue</RouterLink>.
        </p>
      </div>
      <div class="head__go">
        <RouterLink class="btn" :class="volunteerWaiting ? '' : 'btn--ghost'" to="/library/volunteers">
          Volunteer photos<template v-if="volunteerWaiting"> · {{ volunteerWaiting }} to review</template>
        </RouterLink>
        <a v-if="rootUrl" class="btn btn--ghost" :href="rootUrl" target="_blank" rel="noopener">
          <FolderOpen :size="16" aria-hidden="true" /> Open the library
        </a>
      </div>
    </div>

    <p v-if="loading" class="state">Loading…</p>
    <p v-else-if="error" class="state state--err" role="alert">{{ error }}</p>

    <template v-else>
      <!-- Adding -->
      <section class="widget add" aria-labelledby="add-title">
        <h2 id="add-title" class="add__title">Add photos or video</h2>

        <label class="field">
          <span class="field__label">Which part of the library?</span>
          <select v-model="pick" class="input">
            <option value="" disabled>Choose a category…</option>
            <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.folder }}</option>
          </select>
        </label>
        <p v-if="chosen?.caution" class="caution"><AlertTriangle :size="14" aria-hidden="true" /> {{ chosen.caution }}</p>

        <fieldset class="field">
          <legend class="field__label">Can anyone be recognized in them?</legend>
          <label v-for="o in RECOGNIZABLE_OPTIONS" :key="o.value" class="choice">
            <input v-model="recognizable" type="radio" name="recognizable" :value="o.value" />
            <span>{{ o.label }}<small v-if="o.hint">{{ o.hint }}</small></span>
          </label>
        </fieldset>

        <fieldset class="field">
          <legend class="field__label">Are any children in them?</legend>
          <label v-for="o in CHILDREN_OPTIONS" :key="o.value" class="choice">
            <input v-model="children" type="radio" name="children" :value="o.value" />
            <span>{{ o.label }}</span>
          </label>
        </fieldset>
        <p v-if="consent && !consent.ok" class="stop" role="status">{{ consent.reason }}</p>

        <div class="field">
          <label class="btn btn--ghost pickfiles">
            <Upload :size="16" aria-hidden="true" /> Choose photos or video
            <input type="file" accept="image/*,video/*" multiple class="sr" @change="onFiles" />
          </label>
        </div>

        <ul v-if="up.items.value.length" class="files">
          <li v-for="it in up.items.value" :key="it.key" class="file" :class="`file--${it.state}`">
            <img v-if="it.preview" :src="it.preview" alt="" class="file__thumb" />
            <span v-else class="file__thumb file__thumb--icon"><Film v-if="isVideo(it)" :size="18" /><ImageIcon v-else :size="18" /></span>
            <span class="file__name">{{ it.name }} <small>{{ size(it.size) }}</small></span>
            <span v-if="it.state === 'uploading' || it.state === 'waiting'" class="file__bar" :aria-label="`${pct(it.sent, it.size)}% uploaded`">
              <span :style="{ width: `${pct(it.sent, it.size)}%` }" />
            </span>
            <span v-else-if="it.state === 'failed'" class="file__err">{{ it.error }}</span>
            <span v-else class="file__ok">Uploaded</span>
            <button v-if="it.state === 'failed'" class="icon-btn" :aria-label="`Try ${it.name} again`" @click="up.retry(it)"><RotateCcw :size="16" /></button>
            <button class="icon-btn" :aria-label="`Remove ${it.name}`" @click="up.remove(it)"><X :size="16" /></button>
          </li>
        </ul>

        <div class="add__go">
          <button class="btn" :disabled="!canAdd" @click="addToLibrary">
            <Loader2 v-if="saving" :size="16" class="spin" aria-hidden="true" />
            Add {{ up.refs.value.length || '' }} to {{ chosen?.folder ?? 'the library' }}
          </button>
          <span v-if="up.busy.value" class="muted">Waiting for uploads to finish…</span>
        </div>
        <p v-if="result" class="msg" :class="{ 'msg--bad': result.bad }" role="status">
          {{ result.text }} <a v-if="result.url" :href="result.url" target="_blank" rel="noopener">Open the folder</a>
        </p>
      </section>

      <!-- Volunteer photo credits -->
      <section v-if="volunteerPhotos.length" class="widget credits">
        <h2 class="credits__title"><Camera :size="16" aria-hidden="true" /> Photo credits</h2>
        <p class="credits__hint">
          Using a volunteer's photo? Paste their credit at the end of the caption, as they asked.
          Find the photo by its file name.
        </p>
        <input v-model="creditQuery" class="input credits__search" type="search" placeholder="Part of the file name, e.g. food-pantry_2027-01" aria-label="Find a photo by file name" />
        <ul class="credits__list">
          <li v-for="v in creditMatches" :key="v.name" class="credits__item">
            <span class="credits__file">{{ v.name }} <small>{{ v.folder }}</small></span>
            <template v-if="v.credit?.lines">
              <span v-for="row in [{ k: 'Facebook / LinkedIn', t: v.credit.lines.facebook }, { k: 'Instagram', t: v.credit.lines.instagram }]" :key="row.k" class="credits__line">
                <small>{{ row.k }}</small> <code>{{ row.t }}</code>
                <button class="icon-btn" :aria-label="`Copy the ${row.k} credit`" @click="copyLine(row.t)">
                  <Check v-if="copiedLine === row.t" :size="14" /><Copy v-else :size="14" />
                </button>
              </span>
            </template>
            <span v-else class="credits__none">{{ v.credit?.summary ?? 'Photographer unknown' }}<template v-if="v.credit?.summary === 'Not answered yet'"> — no credit until they choose; they're asked on their upload page</template></span>
          </li>
          <li v-if="!creditMatches.length" class="credits__none">No volunteer photo matches that.</li>
        </ul>
      </section>

      <!-- What there is -->
      <div class="grid">
        <article v-for="c in categories" :key="c.id" class="widget cat">
          <header class="cat__head">
            <h2 class="cat__title">{{ c.folder }}</h2>
            <a :href="c.folderUrl" target="_blank" rel="noopener" class="cat__open" :aria-label="`Open ${c.folder} in Drive`">
              <FolderOpen :size="16" aria-hidden="true" />
            </a>
          </header>
          <div class="meter">
            <span class="meter__label">Photos <strong>{{ c.have.photos }}</strong> / {{ c.target.photos }}</span>
            <span class="meter__track"><span class="meter__fill" :style="{ width: `${pct(c.have.photos, c.target.photos)}%` }" /></span>
          </div>
          <div class="meter">
            <span class="meter__label">Clips <strong>{{ c.have.clips }}</strong> / {{ c.target.clips }}</span>
            <span class="meter__track"><span class="meter__fill" :style="{ width: `${pct(c.have.clips, c.target.clips)}%` }" /></span>
          </div>
          <p v-if="c.recent.length" class="cat__recent">Latest: {{ c.recent[0]!.name }} ({{ when(c.recent[0]!.at) }})</p>
          <details class="cat__more">
            <summary>Shots worth getting</summary>
            <ul><li v-for="s in c.shots" :key="s">{{ s }}</li></ul>
            <p v-if="c.caution" class="caution"><AlertTriangle :size="14" aria-hidden="true" /> {{ c.caution }}</p>
          </details>
        </article>
      </div>
    </template>
  </DashboardLayout>
</template>

<style scoped>
.state { color: var(--color-text-secondary); font-size: .875rem; }
.state--err { color: #8a1f1f; }
.muted { color: var(--color-text-secondary); font-size: .8125rem; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

.head { display: flex; flex-wrap: wrap; gap: 1rem; align-items: end; justify-content: space-between; margin-bottom: 1rem; }
.head__lead { font-size: 1.05rem; margin: 0 0 .25rem; }
.head__go { display: flex; gap: .5rem; flex-wrap: wrap; }
.head__sub { font-size: .8125rem; color: var(--color-text-secondary); margin: 0; max-width: 75ch; line-height: 1.5; }

.add { margin-bottom: 1rem; max-width: 48rem; }
.add__title { font-size: 1rem; margin: 0 0 .75rem; }
.field { border: 0; padding: 0; margin: 0 0 1rem; min-width: 0; display: grid; gap: .35rem; }
.field__label { font-size: .875rem; font-weight: 600; padding: 0; }
.input { padding: .5rem .6rem; font: inherit; font-size: .875rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: var(--color-text); max-width: 24rem; }
.choice { display: flex; gap: .5rem; align-items: baseline; font-size: .875rem; cursor: pointer; }
.choice small { display: block; color: var(--color-text-secondary); font-size: .75rem; }
.stop { color: #8a1f1f; font-size: .8125rem; margin: -.4rem 0 1rem; font-weight: 600; }
.caution { display: flex; gap: .4rem; align-items: baseline; color: #8a4a1f; font-size: .8125rem; line-height: 1.45; margin: 0 0 1rem; }
.caution svg { flex: none; position: relative; top: 2px; }
.pickfiles { cursor: pointer; width: fit-content; }

.files { list-style: none; padding: 0; margin: 0 0 1rem; display: grid; gap: .4rem; }
.file { display: grid; grid-template-columns: 2.5rem 1fr auto auto auto; gap: .6rem; align-items: center; font-size: .8125rem; }
.file__thumb { width: 2.5rem; height: 2.5rem; object-fit: cover; border-radius: 4px; background: var(--color-bg); display: grid; place-items: center; color: var(--color-text-secondary); }
.file__name { overflow-wrap: anywhere; }
.file__name small { color: var(--color-text-secondary); margin-left: .3rem; }
.file__bar { width: 6rem; height: .4rem; background: var(--color-bg); border-radius: 999px; overflow: hidden; }
.file__bar span { display: block; height: 100%; background: var(--color-primary-strong); transition: width .2s ease; }
.file__err { color: #8a1f1f; }
.file__ok { color: var(--color-primary-strong); }
.icon-btn { background: none; border: 0; padding: .25rem; cursor: pointer; color: var(--color-text-secondary); }

.add__go { display: flex; gap: 1rem; align-items: center; flex-wrap: wrap; }
.msg { font-size: .8125rem; margin: .75rem 0 0; }
.msg--bad { color: #8a1f1f; }

.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: 1rem; }
.cat__head { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; }
.cat__title { font-size: 1rem; margin: 0 0 .6rem; }
.cat__open { color: var(--color-primary-strong); }
.meter { display: grid; gap: .2rem; margin-bottom: .55rem; }
.meter__label { font-size: .8125rem; color: var(--color-text-secondary); }
.meter__label strong { color: var(--color-text); }
.meter__track { height: .45rem; background: var(--color-bg); border-radius: 999px; overflow: hidden; }
.meter__fill { display: block; height: 100%; background: var(--color-primary-strong); border-radius: 999px; }
.credits { margin: 0 0 1.25rem; }
.credits__title { display: flex; gap: .45rem; align-items: center; font-size: 1rem; margin: 0 0 .35rem; }
.credits__hint { font-size: .8125rem; color: var(--color-text-secondary); margin: 0 0 .6rem; }
.credits__search { max-width: 24rem; margin-bottom: .6rem; }
.credits__list { list-style: none; padding: 0; margin: 0; display: grid; gap: .6rem; }
.credits__item { display: grid; gap: .2rem; font-size: .8125rem; }
.credits__file { font-weight: 600; overflow-wrap: anywhere; }
.credits__file small { font-weight: 400; color: var(--color-text-secondary); margin-left: .35rem; }
.credits__line { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
.credits__line small { color: var(--color-text-secondary); min-width: 8.5rem; }
.credits__line code { overflow-wrap: anywhere; }
.credits__none { color: var(--color-text-secondary); }
.cat__recent { font-size: .75rem; color: var(--color-text-secondary); margin: .3rem 0 0; overflow-wrap: anywhere; }
.cat__more { margin-top: .6rem; font-size: .8125rem; }
.cat__more summary { cursor: pointer; color: var(--color-primary-strong); font-weight: 600; }
.cat__more ul { margin: .5rem 0; padding-left: 1.1rem; line-height: 1.5; }

.btn {
  display: inline-flex; align-items: center; gap: .4rem;
  padding: .5rem .9rem; min-height: 2.5rem;
  border: 1px solid var(--color-primary-strong); border-radius: var(--border-radius);
  background: var(--color-primary-strong); color: #fff;
  font: inherit; font-size: .8125rem; font-weight: 600; cursor: pointer; text-decoration: none;
}
.btn--ghost { background: var(--color-surface); color: var(--color-primary-strong); }
.btn:disabled { opacity: .6; cursor: default; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; } .file__bar span { transition: none; } }
@media (max-width: 560px) { .file { grid-template-columns: 2.5rem 1fr auto auto; } .file__bar, .file__err, .file__ok { grid-column: 2; } }
</style>
