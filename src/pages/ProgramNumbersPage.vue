<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { apiFetch } from '@/lib/api';
import { MONTH_NAMES, monthList, yearCsv, type YearReport, type StatRow, type StatCell } from '@/lib/programStats';

/**
 * The year's program numbers, read live from the monthly stats sheet.
 *
 * Replaces adding up the month tabs by hand. Monthly counts are totalled;
 * head counts ("currently in program", the IFS caseload) show the latest month
 * and the range, because adding them would count the same people every month.
 * Anything in the sheet that isn't a clean number is left out of the totals
 * and listed under "To tidy in the sheet", so the sheet gets more consistent.
 */

const report = ref<YearReport | null>(null);
const years = ref<number[]>([]);
const year = ref<number | null>(null);
const sheetUrl = ref('');
const readAt = ref(0);
const loading = ref(true);
const error = ref('');

async function load() {
  loading.value = true; error.value = '';
  try {
    const res = await apiFetch(`/.netlify/functions/program-stats${year.value ? `?year=${year.value}` : ''}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `The sheet could not be read (${res.status}).`);
    report.value = d.report; years.value = d.years ?? []; sheetUrl.value = d.sheetUrl ?? ''; readAt.value = d.readAt ?? Date.now();
    year.value = d.report?.year ?? null;
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'The sheet could not be read.';
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const short = (m: number) => MONTH_NAMES[m - 1]!.slice(0, 3);
const fmt = (n: number, money: boolean) =>
  money ? `$${n.toLocaleString('en-US', { maximumFractionDigits: n % 1 ? 2 : 0, minimumFractionDigits: n % 1 ? 2 : 0 })}` : n.toLocaleString('en-US');

const span = computed(() => {
  const r = report.value;
  if (!r || !r.months.length) return '';
  const first = r.months[0]!, last = r.months[r.months.length - 1]!;
  return first === last ? `${MONTH_NAMES[first - 1]} ${r.year}` : `${MONTH_NAMES[first - 1]}\u2013${MONTH_NAMES[last - 1]} ${r.year}`;
});

/** Rows grouped under their department, in the sheet's order. */
const groups = computed(() => {
  const out: { department: string; rows: StatRow[] }[] = [];
  for (const row of report.value?.rows ?? []) {
    const g = out[out.length - 1];
    if (g && g.department === row.department) g.rows.push(row);
    else out.push({ department: row.department, rows: [row] });
  }
  return out;
});

const fixes = computed(() => report.value?.notes.filter((n) => n.level === 'fix') ?? []);
const tidies = computed(() => report.value?.notes.filter((n) => n.level === 'tidy') ?? []);
const noteWhere = (m?: number) => (m ? MONTH_NAMES[m - 1] : 'Across the year');

function cellText(c: StatCell | undefined, money: boolean): string {
  if (!c) return '';
  if (c.value != null) return fmt(c.value, money);
  return c.raw.trim() ? c.raw.trim() : '\u2013';
}
const cellClass = (c: StatCell | undefined) => ({
  'cell--off': !!c && c.value == null,
  'cell--note': !!c?.note,
});

function downloadCsv() {
  if (!report.value) return;
  const blob = new Blob([yearCsv(report.value)], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `program-numbers-${report.value.year}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const readTime = computed(() => (readAt.value ? new Date(readAt.value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : ''));
</script>

<template>
  <DashboardLayout page-title="Program numbers">
    <p v-if="loading && !report" class="state">Reading the stats sheet…</p>
    <p v-else-if="error" class="state state--err" role="alert">{{ error }}</p>

    <template v-else-if="report">
      <div class="widget bar">
        <label v-if="years.length > 1" class="bar__f">
          <span>Year</span>
          <select v-model.number="year" @change="load">
            <option v-for="y in years" :key="y" :value="y">{{ y }}</option>
          </select>
        </label>
        <p class="bar__read">Read from the stats sheet at {{ readTime }}.</p>
        <span class="bar__spacer"></span>
        <button type="button" class="btn btn--ghost btn--sm" :disabled="loading" @click="load">{{ loading ? 'Reading…' : 'Read again' }}</button>
        <a v-if="sheetUrl" class="btn btn--ghost btn--sm" :href="sheetUrl" target="_blank" rel="noopener">Open the sheet</a>
        <button type="button" class="btn btn--sm" @click="downloadCsv">Download CSV</button>
      </div>

      <section class="widget intro">
        <h2 class="intro__h">{{ span || report.year }}</h2>
        <p class="intro__p">
          {{ report.months.length }} {{ report.months.length === 1 ? 'month' : 'months' }} in the sheet.
          <strong v-if="report.missing.length">{{ monthList(report.missing) }} {{ report.missing.length === 1 ? 'isn\u2019t' : 'aren\u2019t' }} in the sheet yet, so the totals start from {{ MONTH_NAMES[report.months[0]! - 1] }}.</strong>
        </p>
        <dl class="kinds">
          <div><dt><span class="kind kind--count">Year total</span></dt><dd>Monthly counts, added up. A family who comes back in several months is counted in each.</dd></div>
          <div><dt><span class="kind kind--snap">Head count</span></dt><dd>How many people are in a program at one time. Never added up, since that would count the same people every month; shows the latest month and the range.</dd></div>
        </dl>
        <ul v-if="report.ignoredTabs.length" class="ignored">
          <li v-for="t in report.ignoredTabs" :key="t.tab">Tab <strong>{{ t.tab.trim() }}</strong>: {{ t.reason }}</li>
        </ul>
      </section>

      <details v-if="report.notes.length" class="widget tidy" :open="fixes.length > 0">
        <summary class="tidy__sum">
          To tidy in the sheet
          <span class="tidy__count">{{ fixes.length }} not counted · {{ tidies.length }} to make consistent</span>
        </summary>
        <p class="tidy__p">Each of these is left out of the totals, or makes months hard to line up. Fix it in the sheet and click <em>Read again</em>.</p>
        <h3 v-if="fixes.length" class="tidy__h">Not counted until fixed</h3>
        <ul v-if="fixes.length" class="tidy__list">
          <li v-for="(n, i) in fixes" :key="'f' + i"><span class="tidy__when">{{ noteWhere(n.month) }}</span> {{ n.text }}</li>
        </ul>
        <details v-if="tidies.length" class="tidy__more" :open="!fixes.length">
          <summary class="tidy__h">Counted, but worth making consistent ({{ tidies.length }})</summary>
          <ul class="tidy__list">
            <li v-for="(n, i) in tidies" :key="'t' + i"><span class="tidy__when">{{ noteWhere(n.month) }}</span> {{ n.text }}</li>
          </ul>
        </details>
      </details>

      <div class="widget nums-wrap">
        <table class="nums">
          <caption class="sr-only">Program numbers by month for {{ report.year }}</caption>
          <thead>
            <tr>
              <th scope="col" class="nums__cat">Category</th>
              <th scope="col" class="nums__num nums__year">{{ report.year }}</th>
              <th v-for="m in report.months" :key="m" scope="col" class="nums__num">{{ short(m) }}</th>
            </tr>
          </thead>
          <tbody v-for="g in groups" :key="g.department">
            <tr class="nums__dept"><th :colspan="report.months.length + 2" scope="rowgroup">{{ g.department }}</th></tr>
            <tr v-for="row in g.rows" :key="row.key">
              <th scope="row" class="nums__cat">
                {{ row.category }}
                <span class="kind" :class="row.kind === 'count' ? 'kind--count' : 'kind--snap'">{{ row.kind === 'count' ? 'Year total' : 'Head count' }}</span>
              </th>
              <td class="nums__num nums__year">
                <template v-if="row.kind === 'count'">
                  <strong>{{ row.total != null ? fmt(row.total, row.money) : '\u2013' }}</strong>
                  <span v-if="row.total != null && row.countedMonths.length < report.months.length" class="nums__sub">{{ row.countedMonths.length }} of {{ report.months.length }} months</span>
                </template>
                <template v-else-if="row.latest">
                  <strong>{{ fmt(row.latest.value, row.money) }}</strong>
                  <span class="nums__sub">in {{ short(row.latest.month) }}<template v-if="row.min !== row.max"> · range {{ row.min }}–{{ row.max }}</template></span>
                </template>
                <template v-else>–</template>
              </td>
              <td v-for="m in report.months" :key="m" class="nums__num" :class="cellClass(row.cells[m])" :title="row.cells[m]?.note">
                {{ cellText(row.cells[m], row.money) }}<span v-if="row.cells[m]?.note" class="flag" aria-hidden="true">!</span>
                <span v-if="row.cells[m]?.note" class="sr-only">({{ row.cells[m]!.note }})</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="foot">Cells marked <span class="flag">!</span> have a note (hover, or see <em>To tidy in the sheet</em>). Text in grey isn't a number and isn't counted.</p>
    </template>
  </DashboardLayout>
</template>

<style scoped>
.state { color: var(--color-text-secondary); }
.state--err { color: #8a1f1f; }
.bar { display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; margin-bottom: 1rem; }
.bar__f { display: flex; align-items: center; gap: .4rem; font-size: .75rem; color: var(--color-text-secondary); }
.bar__read { margin: 0; font-size: .8125rem; color: var(--color-text-secondary); }
.bar__spacer { flex: 1; }
.btn { background: var(--color-primary-strong); color: #fff; border: 1px solid var(--color-primary-strong); border-radius: var(--border-radius); font-weight: 600; cursor: pointer; text-decoration: none; display: inline-block; }
.btn--sm { padding: .4rem .9rem; font-size: .8125rem; }
.btn--ghost { background: transparent; color: var(--color-primary-strong); }
.btn:disabled { opacity: .6; cursor: default; }
select { padding: .45rem .55rem; font: inherit; font-size: .8125rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: var(--color-text); }

.intro { margin-bottom: 1rem; }
.intro__h { font-family: var(--font-heading); font-size: 1.5rem; margin: 0 0 .3rem; }
.intro__p { margin: 0 0 .8rem; font-size: .9375rem; }
.intro__p strong { font-weight: 600; }
.kinds { display: grid; gap: .5rem; margin: 0; font-size: .8125rem; color: var(--color-text-secondary); }
@media (min-width: 760px) { .kinds { grid-template-columns: 1fr 1fr; } }
.kinds div { display: flex; gap: .6rem; align-items: baseline; }
.kinds dt { flex: none; }
.kinds dd { margin: 0; }
.ignored { margin: .8rem 0 0; padding-left: 1.1rem; font-size: .8125rem; color: var(--color-text-secondary); }

.kind { display: inline-block; font-size: .6875rem; font-weight: 600; padding: .05rem .4rem; border-radius: 999px; white-space: nowrap; border: 1px solid currentColor; }
.kind--count { color: var(--color-primary-strong); }
.kind--snap { color: #7a5a12; }
.nums__cat .kind { margin-left: .35rem; opacity: .85; }

.tidy { margin-bottom: 1rem; }
.tidy__sum { cursor: pointer; font-family: var(--font-heading); font-size: 1rem; display: flex; flex-wrap: wrap; gap: .3rem .8rem; align-items: baseline; }
.tidy__count { font-family: var(--font-body); font-size: .8125rem; color: var(--color-text-secondary); }
.tidy__p { font-size: .8125rem; color: var(--color-text-secondary); margin: .6rem 0; }
.tidy__h { font-size: .8125rem; font-weight: 700; margin: .9rem 0 .3rem; }
.tidy__more summary { cursor: pointer; }
.tidy__list { margin: 0; padding-left: 1.1rem; font-size: .875rem; line-height: 1.5; }
.tidy__list li { margin-bottom: .25rem; }
.tidy__when { font-weight: 600; margin-right: .2rem; }
.tidy__when::after { content: ':'; }

.nums-wrap { padding: 0; overflow-x: auto; }
.nums { border-collapse: collapse; width: 100%; font-size: .875rem; }
.nums th, .nums td { padding: .45rem .6rem; border-bottom: 1px solid var(--color-border); }
.nums thead th { font-size: .75rem; text-transform: uppercase; letter-spacing: .04em; color: var(--color-text-secondary); text-align: right; background: var(--color-surface); }
.nums thead .nums__cat { text-align: left; }
.nums__cat { text-align: left; font-weight: 500; min-width: 12rem; max-width: 16rem; position: sticky; left: 0; background: var(--color-surface); z-index: 1; }
/* Anchors the hidden screen-reader notes, so they can't stretch the page past the scrolling table. */
.nums td { position: relative; }
.nums__num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nums__year { border-right: 2px solid var(--color-border); min-width: 7.5rem; }
.nums__year strong { font-weight: 700; }
.nums__sub { display: block; font-size: .6875rem; color: var(--color-text-secondary); font-weight: 400; }
.nums__dept th { text-align: left; font-family: var(--font-heading); font-size: .875rem; padding-top: .9rem; background: var(--color-surface-alt, var(--color-surface)); position: sticky; left: 0; }
.cell--off { color: var(--color-text-secondary); font-style: italic; white-space: normal; min-width: 5rem; max-width: 7rem; font-size: .75rem; }
.cell--note { background: rgba(201, 162, 39, .12); }
.flag { display: inline-block; margin-left: .25rem; font-size: .6875rem; font-weight: 700; color: #7a5a12; font-style: normal; }
:global([data-theme="dark"]) .kind--snap, :global([data-theme="dark"]) .flag { color: var(--color-accent); }
:global([data-theme="dark"]) .cell--note { background: rgba(215, 181, 86, .16); }
@media (max-width: 640px) {
  .nums__cat { min-width: 8.5rem; max-width: 9.5rem; }
  .nums__cat .kind { display: block; width: fit-content; margin: .2rem 0 0; }
}
.foot { font-size: .75rem; color: var(--color-text-secondary); margin: .6rem 0 0; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
</style>
