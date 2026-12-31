/**
 * Social card source files: validation, the verification gate, and expansion
 * into one render job per output file.
 *
 * Spec: docs/social-image-system-code-handoff.md §5–6. Pure — no file system,
 * no browser — so every rule is pinned by test/card-spec.test.ts and the
 * renderer only has to draw.
 */
import { factById } from './socialStandards.ts';
import { lintCopy } from './captionLint.ts';
import {
  CARD_PLATFORMS, cardStem, checkSlug, dayCode, type CardPlatform, type CardRatio,
} from './cardNaming.ts';

export type TemplateId = 'stat' | 'statement' | 'cta';

export const TEMPLATE_FIELDS: Record<TemplateId, { required: string[]; optional: string[] }> = {
  stat: { required: ['figure', 'label', 'footer_url'], optional: ['figure_prefix', 'tagline'] },
  statement: { required: ['headline', 'footer_url'], optional: ['subline'] },
  cta: { required: ['headline', 'action_line', 'footer_url'], optional: ['subline'] },
};

export interface CardSource {
  /** An id from FACTS in socialStandards.ts. */
  fact: string;
  period?: string;
  verified_by: string | null;
  verified_on: string | null;
}

export interface CarouselSlide {
  slide: number;
  template: TemplateId;
  /** "main" reuses the card's own template, data and source. */
  same_as?: 'main';
  platforms?: CardPlatform[];
  outputs?: CardRatio[];
  status?: 'verified' | 'unverified';
  source?: CardSource;
  data?: Record<string, string>;
}

export interface CardFile {
  template: TemplateId;
  post_date: string;
  platforms: CardPlatform[];
  outputs: CardRatio[];
  status: 'verified' | 'unverified';
  source?: CardSource;
  alt_text: string;
  data: Record<string, string>;
  carousel?: CarouselSlide[];
}

export interface RenderJob {
  postDate: string;
  slug: string;
  template: TemplateId;
  data: Record<string, string>;
  ratio: CardRatio;
  platform?: CardPlatform;
  slide?: number;
  unverified: boolean;
  /** Name without version or status, e.g. 2027-01-06_wed_guests-served_ig_4x5_s1. */
  stem: string;
  /** What the file is for, printed in the summary. */
  use: string;
}

export interface Expanded {
  jobs: RenderJob[];
  errors: string[];
  warnings: string[];
}

const RATIOS: CardRatio[] = ['4x5', '1x1', '16x9'];

/** LinkedIn always gets its own landscape file at its recommended 1200×627, whatever `outputs` says. */
export const LINKEDIN_RATIO: CardRatio = '191x100';
const HEADLINE_MAX_WORDS = 14;

function words(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

/**
 * Verification for one card or slide. A claim is verified only when its fact
 * is verified in FACTS, someone is named as having checked it, and the file
 * says "verified". Anything less renders with _UNVERIFIED. Claiming
 * "verified" without the first two is an error, not a downgrade.
 */
function gate(where: string, status: string | undefined, source: CardSource | undefined, data: Record<string, string>, errors: string[]): boolean {
  const text = Object.values(data).join(' ');
  if (!source) {
    // A digit or a percentage is a factual claim, and a claim needs a source.
    if (/\d/.test(text)) errors.push(`${where}: states a figure ("${text.match(/[^.]*\d[^.]*/)?.[0].trim()}") but has no source block.`);
    if (status === 'verified') errors.push(`${where}: "verified" needs a source block.`);
    return true;
  }
  const fact = factById(source.fact);
  if (!fact) {
    errors.push(`${where}: source.fact "${source.fact}" is not a fact in socialStandards.ts.`);
    return false;
  }
  if (fact.confidence === 'retired') {
    errors.push(`${where}: fact "${fact.id}" is retired (${fact.claim}).${fact.useInstead ? ` Use instead: ${fact.useInstead}` : ''}`);
    return false;
  }
  if (status === 'verified') {
    const missing = [
      fact.confidence !== 'verified' && `fact "${fact.id}" is ${fact.confidence} in socialStandards.ts`,
      !source.verified_by && 'source.verified_by is empty',
      !source.verified_on && 'source.verified_on is empty',
    ].filter(Boolean);
    if (missing.length) {
      errors.push(`${where}: marked "verified", but ${missing.join('; ')}.`);
      return false;
    }
    return true;
  }
  return false;
}

function checkData(where: string, template: TemplateId, data: Record<string, string> | undefined, errors: string[]) {
  const spec = TEMPLATE_FIELDS[template];
  if (!spec) {
    errors.push(`${where}: unknown template "${template}". Use one of: ${Object.keys(TEMPLATE_FIELDS).join(', ')}.`);
    return;
  }
  if (!data) {
    errors.push(`${where}: has no data.`);
    return;
  }
  for (const f of spec.required) if (!data[f]?.trim()) errors.push(`${where}: data.${f} is required for the ${template} template.`);
  for (const f of Object.keys(data)) {
    if (!spec.required.includes(f) && !spec.optional.includes(f)) errors.push(`${where}: data.${f} is not a ${template} field.`);
  }
  if ((template === 'statement' || template === 'cta') && data.headline && words(data.headline) > HEADLINE_MAX_WORDS) {
    errors.push(`${where}: headline is ${words(data.headline)} words; the limit is ${HEADLINE_MAX_WORDS}.`);
  }
  for (const [f, v] of Object.entries(data)) {
    for (const finding of lintCopy(v)) errors.push(`${where}: data.${f}: ${finding.message}${finding.fix ? ` ${finding.fix}` : ''}`);
  }
}

/** Validate a card file and expand it into render jobs. `slug` comes from the file name. */
export function expandCard(card: CardFile, slug: string): Expanded {
  const errors: string[] = [];
  const warnings: string[] = [];

  const slugErr = checkSlug(slug);
  if (slugErr) errors.push(slugErr);
  let day: string | undefined;
  try {
    day = dayCode(card.post_date);
  } catch (e) {
    errors.push((e as Error).message);
  }
  if (day === 'fri') errors.push(`${card.post_date} is a Friday. Fridays are YouTube only, never FB/IG/LinkedIn.`);
  if (!card.platforms?.length) errors.push('platforms is empty.');
  for (const p of card.platforms ?? []) if (!CARD_PLATFORMS.includes(p)) errors.push(`Unknown platform "${p}". Use fb, ig or li.`);
  if (!card.outputs?.length) errors.push('outputs is empty.');
  for (const r of card.outputs ?? []) if (!RATIOS.includes(r)) errors.push(`Unknown ratio "${r}". Use 4x5, 1x1 or 16x9.`);
  if (!card.alt_text?.trim()) errors.push('alt_text is empty. Every image needs one.');
  for (const finding of lintCopy(card.alt_text ?? '')) errors.push(`alt_text: ${finding.message}${finding.fix ? ` ${finding.fix}` : ''}`);

  checkData('card', card.template, card.data, errors);
  const mainVerified = gate('card', card.status, card.source, card.data ?? {}, errors);
  if (errors.length) return { jobs: [], errors, warnings };

  const jobs: RenderJob[] = [];
  const add = (j: Omit<RenderJob, 'stem' | 'postDate' | 'slug'>) =>
    jobs.push({ ...j, postDate: card.post_date, slug, stem: cardStem({ postDate: card.post_date, slug, platform: j.platform, ratio: j.ratio, slide: j.slide }) });

  const slides = [...(card.carousel ?? [])].sort((a, b) => a.slide - b.slide);
  const hasCarousel = slides.length > 0;
  // LinkedIn is served by its own landscape file; Instagram by the carousel when there is one.
  const shared = card.platforms.filter((p) => p !== 'li' && !(hasCarousel && p === 'ig'));
  if (hasCarousel && !card.platforms.includes('ig')) errors.push('The card has a carousel, but ig is not in platforms. Carousels are Instagram-only.');

  // The single image: one file per ratio for the remaining platforms. A file
  // serving just one platform is tagged with it, as the naming rules require.
  if (shared.length) {
    for (const ratio of card.outputs) {
      add({ template: card.template, data: card.data, ratio, platform: shared.length === 1 ? shared[0] : undefined, unverified: !mainVerified, use: shared.map((p) => p.toUpperCase()).join(' / ') });
    }
  }
  if (card.platforms.includes('li')) {
    add({ template: card.template, data: card.data, ratio: LINKEDIN_RATIO, platform: 'li', unverified: !mainVerified, use: 'LI' });
  }

  slides.forEach((s, i) => {
    const where = `slide ${s.slide}`;
    if (s.slide !== i + 1) errors.push(`Carousel slides must be numbered 1, 2, 3… in order; found ${slides.map((x) => x.slide).join(', ')}.`);
    if (s.platforms && s.platforms.some((p) => p !== 'ig')) errors.push(`${where}: carousel slides are Instagram-only.`);
    const outputs = s.outputs ?? ['4x5'];
    if (s.same_as === 'main') {
      if (s.data || s.source) errors.push(`${where}: same_as "main" takes the card's data and source; remove its own.`);
      for (const ratio of outputs) add({ template: card.template, data: card.data, ratio, platform: 'ig', slide: s.slide, unverified: !mainVerified, use: `Instagram slide ${s.slide}` });
      return;
    }
    checkData(where, s.template, s.data, errors);
    const ok = gate(where, s.status, s.source, s.data ?? {}, errors);
    for (const ratio of outputs) add({ template: s.template, data: s.data ?? {}, ratio, platform: 'ig', slide: s.slide, unverified: !ok, use: `Instagram slide ${s.slide}` });
  });

  if (errors.length) return { jobs: [], errors, warnings };
  if (jobs.some((j) => j.unverified)) warnings.push('Unverified figures: those files carry _UNVERIFIED and must not be posted until the fact is verified.');
  return { jobs, errors, warnings };
}

// ─── Image-mix rows ──────────────────────────────────────────────────────

export interface MixRow {
  post_date: string;
  day: string;
  platform: CardPlatform;
  content_type: 'reel' | 'photo' | 'card' | 'carousel';
  people_in_frame: 'yes' | 'no';
  source: 'real-photo' | 'designed' | 'library';
  notes: string;
}

/** The rows a designed card contributes: one per platform it posts to. */
export function mixRowsFor(card: CardFile, slug: string): MixRow[] {
  const hasCarousel = Boolean(card.carousel?.length);
  return card.platforms.map((platform) => ({
    post_date: card.post_date,
    day: dayCode(card.post_date),
    platform,
    content_type: platform === 'ig' && hasCarousel ? 'carousel' : 'card',
    // A carousel counts by slide 1; designed cards have no people in frame.
    people_in_frame: 'no',
    source: 'designed',
    notes: `card:${slug}`,
  }));
}
