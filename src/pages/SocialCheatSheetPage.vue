<script setup lang="ts">
/**
 * The social media cheat sheet — what Khira asked for (link standards and
 * hashtag standards), plus the checks that caught what a human eye missed.
 *
 * Every value on this page is read from lib/socialStandards.ts. Nothing is
 * retyped here, so when a rule changes it changes in one place and this page
 * follows. That is the whole reason the standards are a module rather than the
 * three PDFs the handoff document proposed: brand guide v1.0 went wrong in six
 * ways in eleven months because a reference document cannot tell its reader it
 * has gone stale.
 *
 * Two things are deliberately withheld rather than shown with a caveat:
 * unverified facts, and terminology Mona has not settled. A warning beside a
 * usable-looking value gets ignored.
 */
import { ref, computed } from 'vue';
import DashboardLayout from '@/components/layout/DashboardLayout.vue';
import {
  APPROVED_LINKS, FACTS, HASHTAG_GROUPS, HASHTAGS, LINK_RULES, PLATFORMS,
  RETIRED_FACTS, WEEKLY_RHYTHM, activeHashtags, checklistFor, platformRule,
  settledTerminology, urlFor, usableFacts, BIO_LINK_URL, type Platform,
} from '@/lib/socialStandards';
import { lintCaption } from '@/lib/captionLint';

const platform = ref<Platform>('facebook');
const caption = ref('');

const rule = computed(() => platformRule(platform.value));
const result = computed(() => lintCaption(caption.value, platform.value));
const hasDraft = computed(() => caption.value.trim().length > 0);

const live = computed(() => new Set(activeHashtags().map((h) => h.tag)));

// Date-bound tags get their own paragraph below with a live/expired verdict, so
// they are held out of the groups rather than printed twice.
const grouped = computed(() =>
  HASHTAG_GROUPS.map((g) => ({
    ...g,
    tags: HASHTAGS.filter((h) => h.group === g.id && !h.dateBound),
  })).filter((g) => g.tags.length > 0)
);

const humanChecks = checklistFor('human');
const terms = settledTerminology();
const facts = usableFacts();

const copied = ref('');
async function copy(text: string, key: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = key;
    setTimeout(() => { if (copied.value === key) copied.value = ''; }, 1600);
  } catch {
    copied.value = '';
  }
}

const signOffText = computed(() => (rule.value.signOff ?? []).join('\n'));
</script>

<template>
  <DashboardLayout page-title="Social cheat sheet">
    <p class="lede">
      The standards for writing a Joseph Center post — links, hashtags, the words we use and the
      ones we do not. Pick the platform you are writing for and the whole page follows it.
    </p>

    <div class="widget pick">
      <span class="pick__label">Writing for</span>
      <div class="pick__opts" role="group" aria-label="Platform">
        <button
          v-for="p in PLATFORMS"
          :key="p.id"
          type="button"
          class="chip"
          :class="{ 'chip--on': platform === p.id }"
          :aria-pressed="platform === p.id"
          @click="platform = p.id"
        >{{ p.name }}</button>
      </div>
      <p class="pick__voice">{{ rule.voice }}</p>
    </div>

    <!-- The linter first. It is the only thing on this page that catches a
         mistake rather than describing one, and both failures we know about
         (a stale #GivingTuesday, a leftover short link) are in its reach. -->
    <div class="widget">
      <h2 class="block__title">Check a caption</h2>
      <p class="block__hint">
        Paste a draft. This checks everything a machine can decide — links, hashtags, banned
        wording, retired figures. It cannot tell you whether the post is any good.
      </p>
      <textarea
        v-model="caption"
        class="draft"
        rows="7"
        :placeholder="`Paste your ${rule.name} caption here…`"
        aria-label="Caption to check"
      ></textarea>

      <div v-if="hasDraft" class="verdict">
        <p
          class="verdict__line"
          :class="result.errors ? 'verdict__line--bad' : result.warnings ? 'verdict__line--warn' : 'verdict__line--ok'"
        >
          <strong>{{ result.errors }}</strong> {{ result.errors === 1 ? 'problem' : 'problems' }},
          <strong>{{ result.warnings }}</strong> to look at
          <span class="verdict__meta">
            · {{ result.hashtags.length }} hashtag{{ result.hashtags.length === 1 ? '' : 's' }}
            ({{ rule.hashtags.min }}–{{ rule.hashtags.max }} wanted)
          </span>
        </p>

        <ul v-if="result.findings.length" class="findings">
          <li v-for="(f, i) in result.findings" :key="i" class="finding" :class="`finding--${f.severity}`">
            <span class="finding__sev">{{ f.severity === 'error' ? 'Fix' : 'Check' }}</span>
            <span class="finding__body">
              {{ f.message }}
              <em v-if="f.fix" class="finding__fix">{{ f.fix }}</em>
            </span>
          </li>
        </ul>

        <!-- Always shown, never conditional on a clean result: passing the
             machine checks is not approval. -->
        <div class="still">
          <p class="still__title">
            {{ result.errors ? 'And once those are fixed, still yours to judge' : 'Still yours to judge' }}
          </p>
          <ul class="still__list">
            <li v-for="c in result.humanChecksRemaining" :key="c.id">{{ c.text }}</li>
          </ul>
        </div>
      </div>
    </div>

    <div class="widget">
      <h2 class="block__title">Links</h2>
      <p class="block__hint">The only URLs that go in a post. Click to copy.</p>
      <ul class="links">
        <li v-for="l in APPROVED_LINKS" :key="l.id">
          <button type="button" class="links__btn" @click="copy(urlFor(l.id), l.id)">
            <span class="links__label">{{ l.label }}</span>
            <code class="links__url">{{ urlFor(l.id) }}</code>
            <span class="links__copy">{{ copied === l.id ? 'Copied' : 'Copy' }}</span>
          </button>
          <p v-if="l.note" class="links__note">{{ l.note }}</p>
        </li>
      </ul>
      <ul class="rules">
        <li v-for="(r, i) in LINK_RULES" :key="i">{{ r }}</li>
      </ul>
      <p v-if="rule.linkStyle === 'link-in-bio'" class="notice">
        <strong>{{ rule.name }} does not make links clickable.</strong> A pasted URL is dead text
        there. Say “link in bio” — and leave the bio alone. It already points at
        <a :href="BIO_LINK_URL" target="_blank" rel="noopener">{{ BIO_LINK_URL }}</a>, which lists
        every link below. Adding a destination here puts it on that page; it is never a reason to
        edit the profile.
      </p>
    </div>

    <div class="widget">
      <h2 class="block__title">Hashtags</h2>
      <p class="block__hint">
        {{ rule.name }} wants <strong>{{ rule.hashtags.min }}–{{ rule.hashtags.max }}</strong
        ><template v-if="rule.hashtags.preferred"> ({{ rule.hashtags.preferred }} preferred)</template>.
        Always CamelCase — #GrandJunction, never #grandjunction.
      </p>
      <div v-for="g in grouped" :key="g.id" class="group">
        <h3 class="group__title">{{ g.label }}</h3>
        <p class="group__guidance">{{ g.guidance }}</p>
        <ul class="tags">
          <li v-for="h in g.tags" :key="h.tag">
            <button type="button" class="tag" @click="copy(`#${h.tag}`, `tag-${h.tag}`)">
              {{ copied === `tag-${h.tag}` ? 'Copied' : `#${h.tag}` }}
            </button>
            <span v-if="h.scope" class="tag__scope">{{ h.scope }}</span>
          </li>
        </ul>
      </div>
      <p class="block__hint">
        Date-bound tags are only ever used on the dates they apply to.
        <template v-for="h in HASHTAGS.filter((t) => t.dateBound)" :key="h.tag">
          <strong>#{{ h.tag }}</strong>
          <span :class="live.has(h.tag) ? 'ok' : 'expired'">
            {{ live.has(h.tag) ? 'is live now' : `expired ${h.validUntil}` }}</span
          >.
        </template>
      </p>
    </div>

    <div v-if="rule.signOff" class="widget">
      <h2 class="block__title">{{ rule.name }} sign-off</h2>
      <p class="block__hint">Every {{ rule.name }} post ends with these two lines.</p>
      <pre class="signoff">{{ signOffText }}</pre>
      <button type="button" class="btn btn--ghost btn--sm" @click="copy(signOffText, 'signoff')">
        {{ copied === 'signoff' ? 'Copied' : 'Copy sign-off' }}
      </button>
    </div>

    <div class="widget">
      <h2 class="block__title">Words</h2>
      <p class="block__hint">
        Left is ours. Right never appears in a post. Anything Mona has not settled is left off this
        list rather than printed as decided.
      </p>
      <div class="table-scroll">
        <table class="words">
          <thead><tr><th>Use</th><th>Never</th></tr></thead>
          <tbody>
            <tr v-for="t in terms" :key="t.id">
              <td>
                <strong>{{ t.use }}</strong>
                <span v-if="t.scope" class="words__scope">{{ t.scope }}</span>
                <span v-if="t.note" class="words__note">{{ t.note }}</span>
              </td>
              <td class="words__bad">
                <template v-if="t.avoid.length">{{ t.avoid.join(' · ') }}</template>
                <span v-else class="words__none">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="widget">
      <h2 class="block__title">Facts you can use</h2>
      <p class="block__hint">
        Each with where it was checked. Anything without a source is not here — if a number you want
        is missing, it has not been verified, and it needs to be before it goes in a post.
      </p>
      <ul class="facts">
        <li v-for="f in facts" :key="f.id">
          <span class="facts__claim">{{ f.claim }}</span>
          <span v-if="f.scope" class="facts__scope">{{ f.scope }}</span>
          <span class="facts__src">{{ f.source }} · checked {{ f.verifiedOn }}</span>
        </li>
      </ul>
      <h3 class="facts__h">Do not use</h3>
      <ul class="facts facts--dead">
        <li v-for="f in RETIRED_FACTS" :key="f.id"><span class="facts__claim">{{ f.claim }}</span></li>
      </ul>
      <p v-if="FACTS.length > facts.length" class="block__hint">
        {{ FACTS.length - facts.length }} more
        {{ FACTS.length - facts.length === 1 ? 'figure is' : 'figures are' }} recorded but unverified,
        so they are withheld here.
      </p>
    </div>

    <div class="widget">
      <h2 class="block__title">The week</h2>
      <ul class="rhythm">
        <li v-for="s in WEEKLY_RHYTHM" :key="s.day">
          <strong>{{ s.day }}</strong>
          <span>{{ s.purpose }}</span>
          <em>{{ s.cta }}</em>
        </li>
      </ul>
    </div>

    <div class="widget">
      <h2 class="block__title">Before you post</h2>
      <p class="block__hint">
        The checks no tool can make for you. The mechanical ones are in “Check a caption” above.
      </p>
      <ul class="final">
        <li v-for="c in humanChecks" :key="c.id">{{ c.text }}</li>
      </ul>
    </div>
  </DashboardLayout>
</template>

<style scoped>
.lede { max-width: 62ch; color: var(--color-text-secondary); line-height: 1.6; margin-bottom: 1.25rem; }
.block__title { font-family: var(--font-heading); font-size: 1.05rem; margin: 0 0 .25rem; }
.block__hint { color: var(--color-text-secondary); font-size: .85rem; line-height: 1.55; margin: 0 0 .85rem; max-width: 70ch; }
.notice { background: color-mix(in srgb, var(--color-accent) 12%, transparent); border-left: 3px solid var(--color-accent); padding: .6rem .8rem; border-radius: 6px; font-size: .85rem; margin: .85rem 0 0; }

.pick { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem 1rem; }
.pick__label { font-size: .8rem; color: var(--color-text-secondary); }
.pick__opts { display: flex; flex-wrap: wrap; gap: .4rem; }
.pick__voice { flex: 1 1 100%; margin: 0; font-size: .85rem; color: var(--color-text-secondary); }
.chip { border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text); padding: .35rem .8rem; border-radius: 999px; font-size: .85rem; cursor: pointer; }
.chip--on { background: var(--color-primary); border-color: var(--color-primary); color: var(--color-text-inverse); }

.draft { width: 100%; font: inherit; font-size: .9rem; line-height: 1.55; padding: .7rem .8rem; border: 1px solid var(--color-border); border-radius: var(--border-radius); background: var(--color-bg); color: var(--color-text); resize: vertical; }
.verdict { margin-top: .9rem; }
.verdict__line { margin: 0 0 .7rem; font-size: .9rem; }
.verdict__line--ok { color: var(--color-primary-strong); }
.verdict__line--warn { color: var(--color-accent); }
.verdict__line--bad { color: #b4472f; }
.verdict__meta { color: var(--color-text-secondary); font-weight: 400; }

.findings { list-style: none; margin: 0 0 1rem; padding: 0; display: grid; gap: .4rem; }
.finding { display: flex; gap: .6rem; align-items: baseline; padding: .55rem .7rem; border-radius: 6px; background: var(--color-bg); border-left: 3px solid var(--color-border); font-size: .85rem; line-height: 1.5; }
.finding--error { border-left-color: #b4472f; }
.finding--warning { border-left-color: var(--color-accent); }
.finding__sev { flex: 0 0 auto; font-size: .7rem; text-transform: uppercase; letter-spacing: .06em; color: var(--color-text-secondary); }
.finding__body { flex: 1; }
.finding__fix { display: block; color: var(--color-text-secondary); font-style: normal; margin-top: .15rem; white-space: pre-line; }

.still { border-top: 1px solid var(--color-border); padding-top: .8rem; }
.still__title { margin: 0 0 .4rem; font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; color: var(--color-text-secondary); }
.still__list { margin: 0; padding-left: 1.1rem; font-size: .85rem; line-height: 1.65; color: var(--color-text-secondary); }

.links { list-style: none; margin: 0 0 1rem; padding: 0; display: grid; gap: .35rem; }
.links__btn { display: flex; align-items: baseline; gap: .7rem; width: 100%; text-align: left; background: var(--color-bg); border: 1px solid var(--color-border); border-radius: 6px; padding: .5rem .7rem; cursor: pointer; font: inherit; color: var(--color-text); }
.links__btn:hover { border-color: var(--color-primary); }
.links__label { flex: 0 0 15rem; font-size: .85rem; }
.links__url { flex: 1; font-size: .8rem; color: var(--color-text-secondary); word-break: break-all; }
.links__copy { flex: 0 0 auto; font-size: .72rem; text-transform: uppercase; letter-spacing: .06em; color: var(--color-primary); }
.links__note { margin: .15rem 0 .3rem 0; font-size: .78rem; color: var(--color-text-secondary); line-height: 1.5; }
.rules { margin: 0; padding-left: 1.1rem; font-size: .85rem; line-height: 1.7; color: var(--color-text-secondary); }

.group { margin: 0 0 1.1rem; }
.group:last-of-type { margin-bottom: 0; }
.group__title { font-family: var(--font-heading); font-size: .8rem; letter-spacing: .06em; text-transform: uppercase; color: var(--color-text-secondary); margin: 0 0 .25rem; }
.group__guidance { font-size: .82rem; color: var(--color-text-secondary); line-height: 1.5; margin: 0 0 .5rem; max-width: 70ch; }
.tags { list-style: none; display: flex; flex-wrap: wrap; gap: .4rem; margin: 0 0 .9rem; padding: 0; }
.tags li { display: flex; align-items: center; gap: .3rem; }
.tag { border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text); border-radius: 999px; padding: .3rem .7rem; font-size: .82rem; cursor: pointer; }
.tag:hover { border-color: var(--color-primary); }
.tag__scope { font-size: .72rem; color: var(--color-text-secondary); }
.ok { color: var(--color-primary-strong); }
.expired { color: #b4472f; }

.signoff { background: var(--color-bg); border: 1px solid var(--color-border); border-radius: 6px; padding: .7rem .8rem; font-size: .85rem; margin: 0 0 .6rem; white-space: pre-line; }
.btn { border: 1px solid var(--color-border); background: var(--color-bg); color: var(--color-text); border-radius: 6px; cursor: pointer; font: inherit; }
.btn--sm { padding: .35rem .75rem; font-size: .82rem; }
.btn--ghost:hover { border-color: var(--color-primary); }

.words { width: 100%; border-collapse: collapse; font-size: .85rem; }
.words th { text-align: left; font-size: .72rem; text-transform: uppercase; letter-spacing: .06em; color: var(--color-text-secondary); border-bottom: 1px solid var(--color-border); padding: 0 .6rem .4rem 0; font-weight: 600; }
.words td { vertical-align: top; padding: .55rem .6rem .55rem 0; border-bottom: 1px solid var(--color-border); line-height: 1.5; }
.words__scope, .words__note { display: block; font-size: .76rem; color: var(--color-text-secondary); margin-top: .15rem; font-weight: 400; }
.words__bad { color: #b4472f; }
.words__none { color: var(--color-text-secondary); }

.facts { list-style: none; margin: 0 0 1rem; padding: 0; display: grid; gap: .5rem; }
.facts__claim { display: block; font-size: .85rem; line-height: 1.5; }
.facts__scope, .facts__src { display: block; font-size: .75rem; color: var(--color-text-secondary); }
.facts__h { font-size: .8rem; text-transform: uppercase; letter-spacing: .06em; color: var(--color-text-secondary); margin: 0 0 .5rem; }
.facts--dead .facts__claim { color: #b4472f; text-decoration: line-through; }

.rhythm { list-style: none; margin: 0; padding: 0; display: grid; gap: .4rem; }
.rhythm li { display: flex; gap: .8rem; align-items: baseline; font-size: .85rem; line-height: 1.5; }
.rhythm strong { flex: 0 0 2.5rem; }
.rhythm span { flex: 1; }
.rhythm em { flex: 0 0 auto; font-style: normal; font-size: .78rem; color: var(--color-text-secondary); }

.final { margin: 0; padding-left: 1.1rem; font-size: .88rem; line-height: 1.8; }

@media (max-width: 640px) {
  .links__btn { flex-wrap: wrap; gap: .25rem; }
  .links__label { flex: 1 1 100%; }
  .rhythm li { flex-wrap: wrap; }
}
</style>
