/**
 * What a giving day actually brought in.
 *
 * Reads Stripe, not the Turso `donations` table, for the reason tax-summary.ts
 * spells out: Turso holds only the gifts the current on-site flow created, and
 * the Harness-era recurring donors have no rows there at all. Stripe is the
 * whole record; Turso is the part of it this site wrote.
 *
 * The /giving page answers the year. This answers the day — which gifts came in,
 * which of them the campaign link can be credited for, who was new, and how it
 * compares to an ordinary day. Stripe's own Payments list shows the first of
 * those and none of the rest.
 *
 *   node --env-file=.env scripts/campaign-report.ts
 *   node --env-file=.env scripts/campaign-report.ts --date 2026-12-08 \
 *     --campaign colorado-gives-2026 --after 08:00
 *
 * Flags: --date YYYY-MM-DD (default 2026-12-01) · --days N (default 1)
 *        --campaign <slug> · --after HH:MM (split the day at a send time)
 */
import Stripe from 'stripe';

const arg = (name: string, fallback = '') => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};

const DATE = arg('date', '2026-12-01');
const DAYS = Number(arg('days', '1'));
const CAMPAIGN = arg('campaign', 'giving-tuesday-2026');
const AFTER = arg('after'); // e.g. 17:24 — the moment the emails landed

/**
 * Local midnight in Denver, as unix seconds.
 *
 * Not a fixed -07:00: this script is meant to be reused, and a campaign day in
 * May is MDT. The offset is read from the zone database for that actual date,
 * so a gift made at 11pm is counted on the day the donor made it.
 */
function denverMidnight(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) throw new Error(`--date wants YYYY-MM-DD, got "${ymd}"`);
  const noon = new Date(Date.UTC(y, m - 1, d, 12));
  const tzn = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    timeZoneName: 'longOffset',
  })
    .formatToParts(noon)
    .find((p) => p.type === 'timeZoneName')!.value;
  const mm = /GMT([+-])(\d{2}):(\d{2})/.exec(tzn);
  if (!mm) throw new Error(`could not read the Denver offset: ${tzn}`);
  const offset = (mm[1] === '-' ? -1 : 1) * (Number(mm[2]) * 3600 + Number(mm[3]) * 60);
  return Math.floor(Date.UTC(y, m - 1, d) / 1000) - offset;
}

const cfg = process.env.JC_STRIPE_CONFIG;
if (!cfg) {
  console.error('JC_STRIPE_CONFIG is not set. Run this from the dashboard directory with --env-file=.env');
  process.exit(1);
}
const { secretKey } = JSON.parse(cfg) as { secretKey: string };
const stripe = new Stripe(secretKey, { apiVersion: '2024-06-20' });

const START = denverMidnight(DATE);
const END = START + DAYS * 86400;
const BASE_START = START - 30 * 86400; // the 30 ordinary days before it
const LAST_YEAR = denverMidnight(`${Number(DATE.slice(0, 4)) - 1}${DATE.slice(4)}`);

const money = (c: number) =>
  `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const clock = (ts: number) =>
  new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  }).format(new Date(ts * 1000));

interface Row {
  created: number; cents: number; refunded: number; net: number;
  email: string; name: string; campaign: string; recurring: boolean; customer: string;
}

async function charges(gte: number, lt: number): Promise<Row[]> {
  const out: Row[] = [];
  for await (const c of stripe.charges.list({
    created: { gte, lt },
    limit: 100,
    expand: ['data.balance_transaction'],
  })) {
    if (c.status !== 'succeeded') continue;
    const bt = c.balance_transaction as Stripe.BalanceTransaction | null;
    out.push({
      created: c.created,
      cents: c.amount,
      refunded: c.amount_refunded,
      // Net is what reached the bank. Gross is the number for a thank-you note;
      // net is the number for a budget, and they are not close enough to blur.
      net: typeof bt === 'object' && bt ? bt.net : c.amount,
      email: (c.billing_details?.email || c.receipt_email || '').toLowerCase(),
      name: c.billing_details?.name || '',
      campaign: (c.metadata?.campaign_slug as string) || '',
      // An invoice means Stripe billed it on a schedule. A recurring donor's
      // monthly gift landing on the campaign day is real money but it is not
      // something the campaign produced, and mixing the two overstates it.
      recurring: Boolean(c.invoice),
      customer: typeof c.customer === 'string' ? c.customer : (c.customer?.id ?? ''),
    });
  }
  return out.sort((a, b) => a.created - b.created);
}

const sum = (r: Row[], k: 'cents' | 'net' | 'refunded') => r.reduce((t, x) => t + x[k], 0);
const line = (s: string) => console.log(s);
const rule = (t: string) => { line(''); line('─'.repeat(66)); line(t); line('─'.repeat(66)); };

const day = await charges(START, END);
const base = await charges(BASE_START, START);
const ly = await charges(LAST_YEAR, LAST_YEAR + DAYS * 86400);

rule(`${DATE}${DAYS > 1 ? ` + ${DAYS - 1} day(s)` : ''} — midnight to midnight, Mountain`);
line(`gifts            ${day.length}`);
line(`gross            ${money(sum(day, 'cents'))}`);
line(`net after fees   ${money(sum(day, 'net'))}`);
if (sum(day, 'refunded')) line(`refunded         ${money(sum(day, 'refunded'))}`);
line(`donors           ${new Set(day.map((r) => r.email || r.customer)).size}`);
if (day.length) line(`average gift     ${money(Math.round(sum(day, 'cents') / day.length))}`);
if (day.length) line(`largest gift     ${money(Math.max(...day.map((r) => r.cents)))}`);

const oneOff = day.filter((r) => !r.recurring);
const auto = day.filter((r) => r.recurring);
line('');
line(`given on the day     ${oneOff.length} gifts, ${money(sum(oneOff, 'cents'))}`);
line(`billed automatically ${auto.length} gifts, ${money(sum(auto, 'cents'))}   (monthly donors, not campaign-driven)`);

// Attribution. The banner and every email button pointed at
// /donate?campaign=<slug>, which DonationFlow.vue forwards into Stripe
// metadata. An untagged one-off reached /donate some other way — typed the
// address, came through social, or found it in the nav.
const tagged = oneOff.filter((r) => r.campaign === CAMPAIGN);
const otherSlug = oneOff.filter((r) => r.campaign && r.campaign !== CAMPAIGN);
line('');
line(`credited to the ${CAMPAIGN} link   ${tagged.length} gifts, ${money(sum(tagged, 'cents'))}`);
line(`untagged one-off gifts             ${oneOff.length - tagged.length - otherSlug.length}`);
for (const r of otherSlug) line(`  other slug: ${r.campaign} — ${money(r.cents)}`);

// First-time donors: no charge in this account before the window. Worth more
// than the day's total, because a first gift is the one that can become a
// second one.
const prior = new Set<string>();
for await (const c of stripe.charges.list({ created: { lt: START }, limit: 100 })) {
  const e = (c.billing_details?.email || c.receipt_email || '').toLowerCase();
  if (e) prior.add(e);
}
const fresh = day.filter((r) => r.email && !prior.has(r.email));
line('');
line(`first-time donors  ${fresh.length}, ${money(sum(fresh, 'cents'))}`);
for (const r of fresh) line(`  ${r.name || r.email} — ${money(r.cents)}`);

// A new monthly commitment is the outcome worth the most over a year.
const subs: Stripe.Subscription[] = [];
for await (const s of stripe.subscriptions.list({
  created: { gte: START, lt: END }, status: 'all', limit: 100,
})) subs.push(s);
line('');
line(`new recurring commitments  ${subs.length}`);
for (const s of subs) {
  const p = s.items.data[0]?.price;
  line(`  ${money(p?.unit_amount ?? 0)}/${p?.recurring?.interval ?? '?'} — ${s.status}` +
    `  (${money((p?.unit_amount ?? 0) * 12)}/yr if it holds)`);
}

if (AFTER) {
  const [h, mi] = AFTER.split(':').map(Number);
  const cut = START + (h ?? 0) * 3600 + (mi ?? 0) * 60;
  const pre = day.filter((r) => r.created < cut);
  const post = day.filter((r) => r.created >= cut);
  line('');
  line(`before ${AFTER}  ${pre.length} gifts, ${money(sum(pre, 'cents'))}`);
  line(`after ${AFTER}   ${post.length} gifts, ${money(sum(post, 'cents'))}`);
}

if (day.length) {
  line('');
  line('every gift:');
  for (const r of day) {
    line(`  ${clock(r.created).padEnd(20)} ${money(r.cents).padStart(11)}  ` +
      `${r.recurring ? 'auto   ' : 'on-day '} ${(r.campaign || '—').padEnd(22)} ${r.name || r.email || '(no name)'}`);
  }
}

rule('CONTEXT');
const perDay = base.length ? sum(base, 'cents') / 30 : 0;
line(`the 30 days before   ${base.length} gifts, ${money(sum(base, 'cents'))}  (${money(Math.round(perDay))}/day)`);
if (perDay) line(`this day             ${money(sum(day, 'cents'))} = ${(sum(day, 'cents') / perDay).toFixed(1)}x an ordinary day`);
line(`same date last year  ${ly.length} gifts, ${money(sum(ly, 'cents'))}`);
