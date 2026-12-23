<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import { apiFetch } from '@/lib/api';

/**
 * Writing to people who gave through an outside platform.
 *
 * Kept apart from the import page on purpose. Loading a CSV is reversible and
 * private; sending 164 emails is neither. A screen whose only job is the send
 * can afford to make the person read the list, name themselves, and type the
 * word — and nothing here happens by a single click on a page they opened for
 * another reason.
 *
 * The send is driven from the browser in chunks because a Netlify function has
 * ten seconds. Each POST writes its own rows before returning, so closing the
 * tab halfway through loses the rest of the run, never the record of what
 * already went out.
 */

interface Skipped { reason: string; count: number; giftCount: number; totalCents: number; sample: string[] }
interface PreviewRow { email: string; greetingName: string; giftCount: number; totalCents: number }
interface Preview {
  source: string; channelLabel: string; year: number; campaign: string;
  giftsInYear: number;
  summary: { people: number; gifts: number; totalCents: number; withoutGreetingName: number };
  skipped: Skipped[];
  alreadySent: number;
  defaultMessage: string;
  from: string; replyTo: string; configured: boolean;
  preview: PreviewRow[];
}

const loading = ref(true);
const error = ref('');
const notice = ref('');
const data = ref<Preview | null>(null);

const source = ref('colorado-gives');
const year = ref(new Date().getFullYear());

const message = ref('');
const senderName = ref('');
const senderTitle = ref('');
const testEmail = ref('');
const confirmText = ref('');

const sending = ref(false);
const sentSoFar = ref(0);
const failedSoFar = ref(0);
const log = ref<string[]>([]);

const money = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const REASONS: Record<string, string> = {
  'no-email': 'No email address on the gift',
  'unreachable-address': 'Address cannot receive mail (the platform’s anonymous placeholder)',
  'already-thanked': 'Already thanked for this campaign',
};

const canSend = computed(() =>
  !!data.value && data.value.configured && data.value.summary.people > 0 &&
  senderName.value.trim().length > 0 && message.value.trim().length > 0 &&
  confirmText.value.trim().toLowerCase() === 'send' && !sending.value
);

async function load() {
  loading.value = true; error.value = '';
  try {
    const res = await apiFetch(
      `/.netlify/functions/thankyou?source=${encodeURIComponent(source.value)}&year=${year.value}`
    );
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || 'Could not load the list');
    data.value = body as Preview;
    if (!message.value) message.value = body.defaultMessage;
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
  }
}

async function post(payload: Record<string, unknown>) {
  const res = await apiFetch('/.netlify/functions/thankyou', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      source: source.value, year: year.value,
      message: message.value.trim(),
      senderName: senderName.value.trim(),
      senderTitle: senderTitle.value.trim() || null,
      ...payload,
    }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

async function sendTest() {
  error.value = ''; notice.value = '';
  try {
    const r = await post({ testEmail: testEmail.value.trim() });
    notice.value = `Test sent to ${r.to}.` +
      (r.loggedAsDonor ? ' That address is one of the donors, so it is now marked done and the real run will skip it.' : '');
    await load();
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}

async function sendAll() {
  if (!canSend.value) return;
  sending.value = true; error.value = ''; notice.value = '';
  sentSoFar.value = 0; failedSoFar.value = 0; log.value = [];
  try {
    for (;;) {
      const r = await post({ confirm: 'yes', limit: 50 });
      sentSoFar.value += r.sent ?? 0;
      failedSoFar.value += r.failed ?? 0;
      log.value.push(
        r.error ? `chunk failed — ${r.error}` : `sent ${r.sent}, ${r.remaining} to go`
      );
      if (r.error) { error.value = r.error; break; }
      if (r.done || (r.sent ?? 0) === 0) break;
    }
    notice.value = `Done. ${sentSoFar.value} sent${failedSoFar.value ? `, ${failedSoFar.value} failed` : ''}.`;
    confirmText.value = '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  } finally {
    sending.value = false;
    await load();
  }
}

onMounted(load);
</script>

<template>
  <DashboardLayout page-title="Thank-you send">
    <div class="widget intro">
      <p>
        A one-off thank-you to people who gave through an outside platform. They received
        the platform's automatic receipt when they gave and, in most cases, nothing else —
        this is the note that should have followed.
      </p>
      <p class="intro__how">
        <strong>There is no ask in it</strong>, and nobody is added to a mailing list. That is
        deliberate: these addresses came from a donation record, not from anyone opting in,
        and Colorado Gives' own guidance is that a request inside a thank-you makes it read
        as insincere. Everyone is written to <strong>once</strong> — the send is logged per
        person, so running it again reaches only people it has not reached.
      </p>
    </div>

    <p v-if="notice" class="state state--ok" role="status">{{ notice }}</p>
    <p v-if="error" class="state state--err" role="alert">{{ error }}</p>

    <p v-if="loading" class="state">Loading…</p>

    <template v-else-if="data">
      <div v-if="!data.configured" class="widget state--err">
        <p><strong>Email is not configured.</strong> <code>RESEND_API_KEY</code> is not set, so nothing can be sent.</p>
      </div>

      <!-- Who would be written to -->
      <div class="widget">
        <div class="bar">
          <h2 class="bar__title">Who this reaches</h2>
          <label>
            <span class="sr">Year</span>
            <select v-model.number="year" @change="load">
              <option v-for="y in [year + 1, year, year - 1, year - 2]" :key="y" :value="y">{{ y }}</option>
            </select>
          </label>
        </div>

        <div class="stats">
          <div class="stat stat--lead">
            <p class="stat__label">People to write to</p>
            <p class="stat__value">{{ data.summary.people }}</p>
            <p class="stat__sub">{{ data.summary.gifts }} gifts · {{ money(data.summary.totalCents) }} given</p>
          </div>
          <div class="stat">
            <p class="stat__label">Already thanked</p>
            <p class="stat__value stat__value--sm">{{ data.alreadySent }}</p>
          </div>
          <div class="stat">
            <p class="stat__label">Gifts recorded in {{ data.year }}</p>
            <p class="stat__value stat__value--sm">{{ data.giftsInYear }}</p>
          </div>
        </div>

        <p v-if="data.summary.withoutGreetingName" class="note">
          {{ data.summary.withoutGreetingName }} of them have no usable first name, so their
          note opens “Hello,” rather than guessing.
        </p>

        <template v-if="data.skipped.length">
          <h3 class="sub">Not written to</h3>
          <div class="table-scroll">
            <table class="table">
              <thead><tr><th>Reason</th><th class="num">People</th><th class="num">Gifts</th><th class="num">Amount</th></tr></thead>
              <tbody>
                <tr v-for="s in data.skipped" :key="s.reason">
                  <td>{{ REASONS[s.reason] ?? s.reason }}</td>
                  <td class="num">{{ s.count || '—' }}</td>
                  <td class="num">{{ s.giftCount }}</td>
                  <td class="num">{{ money(s.totalCents) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <details v-if="data.preview.length" class="rows">
          <summary>First {{ data.preview.length }} recipients</summary>
          <div class="table-scroll">
            <table class="table">
              <thead><tr><th>Address</th><th>Opens with</th><th class="num">Gifts</th><th class="num">Given</th></tr></thead>
              <tbody>
                <tr v-for="r in data.preview" :key="r.email">
                  <td class="id">{{ r.email }}</td>
                  <td>{{ r.greetingName ? `Hi ${r.greetingName},` : 'Hello,' }}</td>
                  <td class="num">{{ r.giftCount }}</td>
                  <td class="num">{{ money(r.totalCents) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="note">Addresses are shortened here on purpose — this is a check that the list looks right, not a donor export.</p>
        </details>
      </div>

      <!-- What it says -->
      <div class="widget">
        <h2 class="bar__title">What it says</h2>
        <label class="field">
          <span>The middle paragraph — what this year's giving went to</span>
          <textarea v-model="message" rows="5"></textarea>
        </label>
        <p class="note">
          The rest of the note is fixed: the greeting, the gift amount, an acknowledgement
          that the platform receipt was all they got, and a closing line saying there is no
          ask. Only this paragraph changes, because only you know what is true this year.
        </p>

        <div class="row">
          <label class="field">
            <span>Signed by</span>
            <input v-model="senderName" type="text" placeholder="Your name" />
          </label>
          <label class="field">
            <span>Title (optional)</span>
            <input v-model="senderTitle" type="text" placeholder="Director of…" />
          </label>
        </div>
        <p class="note">From {{ data.from }} · replies go to {{ data.replyTo }}</p>
      </div>

      <!-- Test -->
      <div class="widget">
        <h2 class="bar__title">Send yourself one first</h2>
        <div class="row">
          <label class="field field--wide">
            <span>Test address</span>
            <input v-model="testEmail" type="email" placeholder="you@josephcentergj.com" />
          </label>
          <button class="btn btn--ghost" :disabled="!testEmail.trim() || !senderName.trim()" @click="sendTest">
            Send test
          </button>
        </div>
        <p class="note">
          Goes to that address only. If it happens to be a donor's own address it is logged,
          so the real run will not send them a second copy.
        </p>
      </div>

      <!-- Send -->
      <div class="widget">
        <h2 class="bar__title">Send</h2>
        <p class="state--warn">
          This writes to <strong>{{ data.summary.people }}</strong> real people and cannot be
          undone. Read the test first.
        </p>
        <div class="row">
          <label class="field">
            <span>Type <strong>send</strong> to confirm</span>
            <input v-model="confirmText" type="text" autocomplete="off" />
          </label>
          <button class="btn" :disabled="!canSend" @click="sendAll">
            {{ sending ? `Sending… ${sentSoFar} of ${data.summary.people}` : `Send ${data.summary.people} thank-yous` }}
          </button>
        </div>
        <ul v-if="log.length" class="log">
          <li v-for="(l, i) in log" :key="i">{{ l }}</li>
        </ul>
      </div>
    </template>
  </DashboardLayout>
</template>

<style scoped>
.intro { display: grid; gap: 0.5rem; }
.intro p { margin: 0; max-width: 72ch; line-height: 1.5; }
.intro__how { font-size: 0.9rem; opacity: 0.85; }
.bar { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
.bar__title { margin: 0 0 0.75rem; font-size: 1.05rem; }
.sub { margin: 1.25rem 0 0.25rem; font-size: 0.95rem; }
.note { margin: 0.5rem 0 0; font-size: 0.85rem; opacity: 0.8; max-width: 80ch; line-height: 1.5; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

.row { display: flex; gap: 1rem; flex-wrap: wrap; align-items: flex-end; margin-top: 0.75rem; }
.field { display: grid; gap: 0.25rem; font-size: 0.85rem; }
.field--wide { flex: 1 1 18rem; }
.field textarea, .field input { font: inherit; padding: 0.4rem 0.5rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: inherit; width: 100%; }
.field textarea { min-width: min(60ch, 100%); line-height: 1.5; resize: vertical; }

.table { width: 100%; border-collapse: collapse; margin-top: 0.5rem; font-size: 0.9rem; }
.table th, .table td { text-align: left; padding: 0.4rem 0.6rem; border-bottom: 1px solid rgba(128, 128, 128, 0.2); }
.table .num { text-align: right; font-variant-numeric: tabular-nums; }
.table .id { font-size: 0.78rem; opacity: 0.75; }

.rows { margin-top: 0.9rem; font-size: 0.88rem; }
.rows summary { cursor: pointer; font-weight: 600; }

.log { margin: 0.75rem 0 0; padding-left: 1.2rem; font-size: 0.85rem; display: grid; gap: 0.2rem; }

/* Shared look with the other giving pages. Those classes are scoped there
   rather than global, so they are restated here instead of being inherited. */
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
.stat__value--sm { font-size: 1.05rem; }
.stat__sub { margin: .1rem 0 0; font-size: .7rem; color: var(--color-text-secondary); }

.btn { background: var(--color-primary-strong); color: #fff; border: 0; border-radius: var(--border-radius); font-weight: 600; cursor: pointer; padding: .5rem 1rem; }
.btn--ghost { background: none; color: var(--color-text-secondary); border: 1px solid var(--color-border); }
.btn:disabled { opacity: .6; cursor: not-allowed; }

select { font: inherit; padding: .3rem .4rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-surface); color: inherit; }

@media (max-width: 720px) {
  .stat--lead { grid-column: span 1; }
}
</style>
