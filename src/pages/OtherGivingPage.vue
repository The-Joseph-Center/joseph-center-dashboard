<script setup lang="ts">
import { ref, computed } from 'vue';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { apiFetch } from '@/lib/api';
import {
  parseCsv, guessMapping, missingRequired, normalizeRows, summarize,
  FIELDS, type Mapping, type NormalizedGift, type RowProblem, type ImportSummary,
} from '@/lib/giftImport';

// Giving that never touched our Stripe account.
//
// The Joseph Center's Colorado Gives account has been receiving gifts the whole
// time this dashboard has existed, and no screen here could see one of them. So
// "Total received" on the giving page was short by a whole channel, and a donor
// who gave only through Colorado Gives never appeared in Mona's letter list —
// invisible, with nothing to say they were missing.
//
// This is an upload rather than a sync because there is nothing to sync with:
// ColoradoGives.org is a white-labeled Mightycause, which publishes no API for
// organizations. The export lives in their organization dashboard under
// Reports > Donations.
//
// The column mapping is shown and editable because we have never seen the file.
// Guessing headers and hoping is how an import puts a fee column in the gross
// total and nobody notices until a 990.

interface Channel {
  source: string; gifts: number; grossCents: number; netCents: number | null;
  donors: number; recurringCents: number; lastImportedAt: number | null; byMonth: number[];
}
interface Donor {
  key: string; source: string; name: string; email: string;
  address: string; city: string; state: string; zip: string;
  gifts: number; totalCents: number; firstGift: number; lastGift: number;
  recurring: boolean; anonymous: boolean;
}

const loading = ref(true);
const error = ref('');
const notice = ref('');
const ready = ref(true);
const setupNote = ref('');

const sources = ref<Record<string, string>>({});
const years = ref<number[]>([]);
const year = ref<number | null>(null);
const channels = ref<Channel[]>([]);
const donors = ref<Donor[]>([]);
const refundedCount = ref(0);

// --- the upload -----------------------------------------------------------

const source = ref('colorado-gives');
const fileName = ref('');
const headers = ref<string[]>([]);
const dataRows = ref<string[][]>([]);
const mapping = ref<Mapping>({});
const importing = ref(false);

const money = (c: number) =>
  `$${(c / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** Re-normalized on every mapping change, so the preview always matches what Import would store. */
const parsed = computed<{ gifts: NormalizedGift[]; problems: RowProblem[]; anyDerivedIds: boolean } | null>(() => {
  if (!headers.value.length) return null;
  return normalizeRows(headers.value, dataRows.value, mapping.value);
});
const preview = computed<ImportSummary | null>(() => (parsed.value ? summarize(parsed.value.gifts) : null));
const missing = computed(() => (headers.value.length ? missingRequired(mapping.value) : []));
const skipped = computed(() => parsed.value?.problems.filter((p) => p.severity === 'skip') ?? []);
const warnings = computed(() => parsed.value?.problems.filter((p) => p.severity === 'warn') ?? []);
const canImport = computed(
  () => !!parsed.value?.gifts.length && !missing.value.length && !importing.value
);

async function load() {
  loading.value = true; error.value = '';
  try {
    const res = await apiFetch(`/.netlify/functions/external-gifts${year.value ? `?year=${year.value}` : ''}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || String(res.status));
    const d = await res.json();
    ready.value = d.ready !== false;
    setupNote.value = d.note ?? '';
    sources.value = d.sources ?? {};
    years.value = d.years ?? [];
    year.value = d.year ?? year.value;
    channels.value = d.channels ?? [];
    donors.value = d.donors ?? [];
    refundedCount.value = d.refundedCount ?? 0;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not load the other-giving figures.';
  } finally {
    loading.value = false;
  }
}
load();

function pickYear(y: number) {
  year.value = y;
  load();
}

async function onFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;

  notice.value = ''; error.value = '';
  fileName.value = file.name;

  try {
    const rows = parseCsv(await file.text());
    if (rows.length < 2) {
      error.value = 'That file has no data rows.';
      headers.value = []; dataRows.value = [];
      return;
    }
    headers.value = rows[0]!.map((h) => h.trim());
    dataRows.value = rows.slice(1);
    mapping.value = guessMapping(headers.value);
  } catch {
    error.value = 'Could not read that file as a CSV.';
  }
}

function clearFile() {
  fileName.value = ''; headers.value = []; dataRows.value = []; mapping.value = {};
}

async function runImport() {
  if (!parsed.value || !canImport.value) return;
  importing.value = true; error.value = ''; notice.value = '';
  try {
    const res = await apiFetch('/.netlify/functions/external-gifts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: source.value, gifts: parsed.value.gifts }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));

    notice.value =
      `${d.inserted} new gift${d.inserted === 1 ? '' : 's'} imported` +
      (d.updated ? `, ${d.updated} already here and refreshed` : '') + '.';
    clearFile();
    await load();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'The import failed.';
  } finally {
    importing.value = false;
  }
}

async function clearChannelYear(src: string) {
  const label = sources.value[src] ?? src;
  if (!window.confirm(
    `Remove every ${label} gift recorded for ${year.value}?\n\n` +
    `This only clears the copy in this dashboard. Colorado Gives keeps its own records, ` +
    `so the fix for a bad import is to clear and upload the export again.`
  )) return;

  error.value = ''; notice.value = '';
  try {
    const res = await apiFetch(
      `/.netlify/functions/external-gifts?source=${encodeURIComponent(src)}&year=${year.value}&confirm=yes`,
      { method: 'DELETE' }
    );
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || String(res.status));
    notice.value = `Removed ${d.removed} gift${d.removed === 1 ? '' : 's'}.`;
    await load();
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not clear that channel.';
  }
}
</script>

<template>
  <DashboardLayout page-title="Other giving channels">
    <div class="widget intro">
      <p>
        Gifts that did not come through the website. The year-end giving page reads our
        Stripe account, which only sees <code>/donate</code> — so anything given through
        Colorado Gives, or handed over as cash or a check, is invisible there until it is
        recorded here.
      </p>
      <p class="intro__how">
        <strong>Colorado Gives:</strong> sign in to the organization dashboard, open
        <em>Reports &rsaquo; Donations</em>, set the date range, and use the download icon to
        get the full CSV. They publish no API, so this is a file upload rather than an
        automatic sync.
      </p>
    </div>

    <p v-if="notice" class="state state--ok" role="status">{{ notice }}</p>
    <p v-if="error" class="state state--err" role="alert">{{ error }}</p>

    <div v-if="!ready" class="widget state--err">
      <p><strong>Not set up yet.</strong> {{ setupNote }}</p>
    </div>

    <template v-else>
      <p v-if="loading" class="state">Loading…</p>

      <template v-else>
        <!-- What is already recorded -->
        <div class="widget">
          <div class="bar">
            <h2 class="bar__title">Recorded for</h2>
            <label>
              <span class="sr">Year</span>
              <select :value="year" @change="pickYear(Number(($event.target as HTMLSelectElement).value))">
                <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
              </select>
            </label>
          </div>

          <p v-if="!channels.length" class="state">
            Nothing recorded for {{ year }} yet. Upload an export below.
          </p>

          <div v-else class="table-scroll">
            <table class="table">
              <thead>
                <tr>
                  <th>Channel</th><th class="num">Gifts</th><th class="num">Received</th>
                  <th class="num">Net</th><th class="num">Donors</th><th>Last import</th><th></th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in channels" :key="c.source">
                  <td>{{ sources[c.source] ?? c.source }}</td>
                  <td class="num">{{ c.gifts.toLocaleString() }}</td>
                  <td class="num">{{ money(c.grossCents) }}</td>
                  <!-- A dash rather than a number when the export did not report
                       fees on every row: an unreported fee is not a zero fee. -->
                  <td class="num">{{ c.netCents === null ? '—' : money(c.netCents) }}</td>
                  <td class="num">{{ c.donors.toLocaleString() }}</td>
                  <td>{{ c.lastImportedAt ? day(c.lastImportedAt) : '—' }}</td>
                  <td class="num">
                    <button type="button" class="btn btn--ghost btn--sm" @click="clearChannelYear(c.source)">
                      Clear {{ year }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <p v-if="refundedCount" class="note">
            {{ refundedCount }} refunded gift{{ refundedCount === 1 ? '' : 's' }}
            {{ refundedCount === 1 ? 'is' : 'are' }} on file for {{ year }} and
            {{ refundedCount === 1 ? 'is' : 'are' }} left out of every total above.
          </p>
          <p v-if="donors.length" class="note">
            {{ donors.length }} donor{{ donors.length === 1 ? '' : 's' }} in {{ year }},
            {{ donors.filter((d) => d.address).length }} with a mailing address.
          </p>
        </div>

        <!-- Upload -->
        <div class="widget">
          <h2 class="bar__title">Upload an export</h2>

          <div class="upload">
            <label class="upload__field">
              <span>Channel</span>
              <select v-model="source">
                <option v-for="(label, key) in sources" :key="key" :value="key">{{ label }}</option>
              </select>
            </label>

            <label class="upload__field">
              <span>CSV file</span>
              <input type="file" accept=".csv,text/csv" @change="onFile" />
            </label>
          </div>

          <template v-if="headers.length">
            <p class="note">
              <strong>{{ fileName }}</strong> — {{ headers.length }} columns,
              {{ dataRows.length.toLocaleString() }} data rows.
              <button type="button" class="btn btn--ghost btn--sm" @click="clearFile">Choose another file</button>
            </p>

            <h3 class="sub">Columns</h3>
            <p class="note">
              Guessed from the headers. Check the ones that matter — the amount especially,
              since a file with both <em>Amount</em> and <em>Fee Amount</em> is easy to read
              the wrong way round.
            </p>

            <div class="mapgrid">
              <label v-for="spec in FIELDS" :key="spec.field" class="mapgrid__row">
                <span class="mapgrid__label">
                  {{ spec.label }}<em v-if="spec.required" class="req" title="required">*</em>
                </span>
                <select
                  :value="mapping[spec.field] ?? -1"
                  @change="mapping = { ...mapping, [spec.field]: Number(($event.target as HTMLSelectElement).value) }"
                >
                  <option :value="-1">— not in this file —</option>
                  <option v-for="(h, i) in headers" :key="i" :value="i">{{ h || `(column ${i + 1})` }}</option>
                </select>
                <span v-if="spec.hint" class="mapgrid__hint">{{ spec.hint }}</span>
              </label>
            </div>

            <p v-if="missing.length" class="state state--err">
              Still needed before this can be imported:
              {{ missing.map((f) => f.label).join(', ') }}.
            </p>

            <!-- Preview -->
            <template v-if="preview && parsed">
              <h3 class="sub">What would be imported</h3>
              <div class="stats">
                <div class="stat stat--lead">
                  <p class="stat__label">Received</p>
                  <p class="stat__value">{{ money(preview.grossCents) }}</p>
                  <p class="stat__sub">{{ preview.gifts.toLocaleString() }} gifts</p>
                </div>
                <div class="stat">
                  <p class="stat__label">Net</p>
                  <p class="stat__value">{{ preview.netCents === null ? '—' : money(preview.netCents) }}</p>
                  <p class="stat__sub">{{ preview.netCents === null ? 'not in this export' : 'after fees' }}</p>
                </div>
                <div class="stat">
                  <p class="stat__label">Donors</p>
                  <p class="stat__value">{{ preview.donors.toLocaleString() }}</p>
                  <p class="stat__sub">{{ preview.withAddress }} with an address</p>
                </div>
                <div class="stat">
                  <p class="stat__label">Dates</p>
                  <p class="stat__value stat__value--sm">
                    {{ preview.firstGift ? day(preview.firstGift) : '—' }}
                  </p>
                  <p class="stat__sub">to {{ preview.lastGift ? day(preview.lastGift) : '—' }}</p>
                </div>
                <div class="stat">
                  <p class="stat__label">Recurring</p>
                  <p class="stat__value">{{ preview.recurring.toLocaleString() }}</p>
                  <p class="stat__sub">{{ preview.anonymous }} anonymous</p>
                </div>
              </div>

              <p class="note">
                Check the dates above against the range you exported. If they look a day out,
                the file is probably not in Mountain time and the gifts near midnight will sit
                on the wrong day.
              </p>

              <p v-if="parsed.anyDerivedIds" class="state state--warn">
                This export has no donation ID column, so each gift is identified by its own
                date, amount, donor and fund. Re-importing the same range is still safe, but if
                Colorado Gives later <em>corrects</em> a gift, the corrected version will import
                as a second gift. If the export has an ID column, map it above.
              </p>

              <details v-if="skipped.length" class="rows">
                <summary>{{ skipped.length }} row{{ skipped.length === 1 ? '' : 's' }} would be skipped</summary>
                <ul>
                  <li v-for="(p, i) in skipped.slice(0, 50)" :key="i">Line {{ p.line }}: {{ p.message }}</li>
                </ul>
                <p v-if="skipped.length > 50" class="note">…and {{ skipped.length - 50 }} more.</p>
              </details>

              <details v-if="warnings.length" class="rows">
                <summary>{{ warnings.length }} warning{{ warnings.length === 1 ? '' : 's' }} (these rows import)</summary>
                <ul>
                  <li v-for="(p, i) in warnings.slice(0, 50)" :key="i">Line {{ p.line }}: {{ p.message }}</li>
                </ul>
              </details>

              <details v-if="parsed.gifts.length" class="rows">
                <summary>First rows, as they would be stored</summary>
                <div class="table-scroll">
                  <table class="table">
                    <thead>
                      <tr><th>Date</th><th>Donor</th><th class="num">Amount</th><th>Fund</th><th>ID</th></tr>
                    </thead>
                    <tbody>
                      <tr v-for="g in parsed.gifts.slice(0, 10)" :key="g.externalId">
                        <td>{{ day(g.givenAt) }}</td>
                        <td>{{ g.donorName || '(no name)' }}<span v-if="g.donorEmail"> · {{ g.donorEmail }}</span></td>
                        <td class="num">{{ money(g.grossCents) }}</td>
                        <td>{{ g.designation || '—' }}</td>
                        <td class="id">{{ g.derivedId ? '(derived)' : g.externalId }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </details>

              <button type="button" class="btn" :disabled="!canImport" @click="runImport">
                {{ importing ? 'Importing…' : `Import ${preview.gifts.toLocaleString()} gifts` }}
              </button>
              <p class="note">
                Importing the same export twice does not double-count — a gift already on file
                is refreshed rather than added again.
              </p>
            </template>
          </template>
        </div>
      </template>
    </template>
  </DashboardLayout>
</template>

<style scoped>
.intro { display: grid; gap: 0.5rem; }
.intro p { margin: 0; max-width: 70ch; line-height: 1.5; }
.intro__how { font-size: 0.9rem; opacity: 0.85; }
.bar { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
.bar__title { margin: 0 0 0.75rem; font-size: 1.05rem; }
.sub { margin: 1.25rem 0 0.25rem; font-size: 0.95rem; }
.note { margin: 0.5rem 0 0; font-size: 0.85rem; opacity: 0.8; max-width: 80ch; line-height: 1.5; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

.table { width: 100%; border-collapse: collapse; margin-top: 0.5rem; font-size: 0.9rem; }
.table th, .table td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid rgba(128, 128, 128, 0.2); }
.table .num { text-align: right; font-variant-numeric: tabular-nums; }
.table .id { font-size: 0.75rem; opacity: 0.7; }

.upload { display: flex; gap: 1.5rem; flex-wrap: wrap; align-items: flex-end; }
.upload__field { display: grid; gap: 0.25rem; font-size: 0.85rem; }

.mapgrid { display: grid; gap: 0.6rem; margin-top: 0.75rem; }
.mapgrid__row { display: grid; grid-template-columns: 11rem minmax(12rem, 20rem) 1fr; gap: 0.75rem; align-items: center; font-size: 0.85rem; }
.mapgrid__label { font-weight: 600; }
.mapgrid__hint { font-size: 0.78rem; opacity: 0.7; line-height: 1.4; }
.req { color: #b4232a; font-style: normal; margin-left: 0.15rem; }

.rows { margin-top: 0.9rem; font-size: 0.88rem; }
.rows summary { cursor: pointer; font-weight: 600; }
.rows ul { margin: 0.5rem 0 0; padding-left: 1.2rem; display: grid; gap: 0.2rem; }

.stat__value--sm { font-size: 1.05rem; }

/* Shared look with the year-end giving page. Those classes are scoped there
   rather than global, so they are restated here instead of being inherited —
   the alternative is this page quietly looking like a different product. */
.state { color: var(--color-text-secondary); }
.state--err { color: #8a1f1f; }
.state--ok { color: var(--color-primary-strong); }
.state--warn { color: #8a5a1f; max-width: 80ch; line-height: 1.5; }

.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr)); gap: .75rem; margin: .75rem 0 1rem; }
.stat { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--border-radius); padding: .85rem 1rem; }
.stat--lead { grid-column: span 2; }
.stat__label { margin: 0; font-family: var(--font-heading); font-size: .65rem; font-weight: 600; letter-spacing: .05em; text-transform: uppercase; color: var(--color-text-secondary); }
.stat__value { margin: .2rem 0 0; font-size: 1.35rem; font-weight: 700; }
.stat--lead .stat__value { font-size: 1.9rem; }
.stat__sub { margin: .1rem 0 0; font-size: .7rem; color: var(--color-text-secondary); }

.btn { background: var(--color-primary-strong); color: #fff; border: 0; border-radius: var(--border-radius); font-weight: 600; cursor: pointer; padding: .5rem 1rem; }
.btn--sm { padding: .35rem .8rem; font-size: .8125rem; }
.btn--ghost { background: none; color: var(--color-text-secondary); border: 1px solid var(--color-border); }
.btn:disabled { opacity: .6; cursor: not-allowed; }

select, input[type='file'] { font: inherit; padding: .3rem .4rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: inherit; }

@media (max-width: 720px) {
  .mapgrid__row { grid-template-columns: 1fr; }
  .mapgrid__hint { display: none; }
}
</style>
