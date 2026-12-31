/**
 * JC social media standards, as data.
 *
 * Source: docs/brand-and-social/social-media-standards-handoff.md (Dec 2026).
 *
 * ─── Why this is a module and not three PDFs ─────────────────────────────
 * The handoff document exists because brand guide v1.0 (Jan 2026) drifted:
 * within eleven months it was wrong about transitional housing, "hand up not
 * a handout", the Harness donate link, the number served, Day Shelter laundry
 * and phone, and the funding sentence. A printed reference has no way to tell
 * its reader it has gone stale.
 *
 * So the standards live here once, and the cheat sheet, the caption linter and
 * the dashboard section are all views of this file. A generated PDF carries the
 * date it was generated and a pointer back to the dashboard, which makes it a
 * snapshot rather than a second source of truth.
 *
 * Everything here is data and pure functions — no network, no Turso, no DOM —
 * so it is importable from a Netlify function, a Vue page, a test, or a script
 * that renders a PDF.
 *
 * ─── Editing ─────────────────────────────────────────────────────────────
 * Add to the arrays. The consistency test (test/social-standards.test.ts) will
 * fail if an id repeats, a fact is missing its source, a hashtag is not
 * CamelCase, or a date-bound hashtag has no expiry — so the file cannot quietly
 * rot in the ways v1.0 did.
 */

/** The Okta group that owns this work.
 *
 * NOT "Social Media Manager" — that group does not exist. The handoff document
 * names it twice and says it already exists; it does not. The real group is
 * below, and it is the one `capabilities.ts` gates every content tool on. */
export const SOCIAL_OKTA_GROUP = 'Social Media & Content' as const;

export const SITE_ORIGIN = 'https://josephcentergj.com' as const;

/**
 * Where the Instagram bio link points, permanently.
 *
 * The page is built from `publishedLinks()` below, so a new destination
 * reaches visitors by being added to APPROVED_LINKS — not by anybody editing
 * the bio. That is the whole point: the `f.mtr.cool` link outlived its
 * campaign because taking it down meant remembering to edit a profile.
 *
 * It is set in the Instagram APP — Profile -> Edit profile -> Links -> Add
 * external link. The field on instagram.com is read-only, which is worth
 * writing down because it costs half an hour to rediscover.
 */
export const BIO_LINK_PATH = '/links' as const;
export const BIO_LINK_URL = `${SITE_ORIGIN}${BIO_LINK_PATH}` as const;

export type Platform = 'facebook' | 'instagram' | 'linkedin' | 'youtube';

export type Confidence =
  /** Checked against a named primary source on `verifiedOn`. */
  | 'verified'
  /** Repeated in our own documents, but no primary source found. Usable only
   *  after someone verifies it — this is the state the handoff doc warns about
   *  when it says any public stat needs a source. */
  | 'unverified'
  /** Known wrong. Kept so the linter can catch it being used again. */
  | 'retired';

// ─── Terminology ──────────────────────────────────────────────────────────

export interface TermRule {
  id: string;
  /** The approved wording. */
  use: string;
  /** Wordings that must never appear. Matched case-insensitively on word
   *  boundaries by the linter, so keep these as the bare phrase. */
  avoid: string[];
  /** Where the rule applies, when it is not every post. */
  scope?: string;
  note?: string;
  /** True when staff have not settled the wording. The cheat sheet must omit
   *  unresolved rules rather than print them as decided. */
  unresolved?: boolean;
}

export const TERMINOLOGY: TermRule[] = [
  {
    id: 'guests',
    use: 'Guests',
    avoid: ['clients', 'the homeless', 'homeless people'],
    scope: 'Day Shelter, Food Pantry, Golden Girls, Family Center',
    note: 'For IFS, say "the people we serve".',
  },
  {
    id: 'experiencing-homelessness',
    use: 'Experiencing homelessness',
    avoid: ['being homeless', 'after homelessness'],
    note: 'Also "after experiencing homelessness".',
  },
  {
    id: 'temporary-housing',
    use: 'Temporary housing',
    avoid: ['transitional housing'],
    note: 'Brand guide v1.0 says transitional housing. v1.0 is wrong.',
  },
  {
    id: 'hand-forward',
    use: 'A hand forward',
    avoid: ['a hand up, not a handout', 'hand up not a handout', 'handout'],
  },
  {
    id: 'care-advocacy',
    use: 'Care advocacy',
    avoid: ['case management'],
    unresolved: true,
    note:
      'Mona updated this to "care advocacy"; brand guide v1.0 still says ' +
      '"wraparound services". Unresolved until Mona confirms which stands, and ' +
      'whether it covers IFS. Omitted from the cheat sheet until then.',
  },
  {
    id: 'gift-language',
    use: 'Financial partnership / monthly partner / "your gift"',
    avoid: ['donations'],
    scope: 'When making an ask',
    note: '"Donations" is fine when reporting, not when asking.',
  },
  {
    id: 'any-amount',
    use: 'A gift of any amount',
    avoid: ['a gift of any size', 'gift of any size', 'any size'],
  },
  {
    id: 'funding-model',
    use: '100% community and foundation funded, with no government grants',
    avoid: ['100% community-funded', '100% donor funded', '100% donor-funded'],
    note: 'Use the full sentence exactly. The short forms are factually wrong.',
  },
  {
    id: 'bridge',
    use: 'JC is the bridge; donors strengthen or sustain it',
    avoid: ['build a bridge', 'building the bridge', 'help build a bridge'],
  },
  {
    id: 'our-ladies',
    use: '"Our ladies" is approved for Golden Girls guests',
    avoid: [],
    scope: 'Golden Girls only',
  },
  {
    id: 'first-names',
    use: 'First names only',
    avoid: [],
    note:
      'Project rule: never a last name of any staff member or guest. The ' +
      'linter flags capitalised word pairs for a human to confirm.',
  },
  {
    id: 'peer-180',
    use: 'Peer 180',
    avoid: ['Pier 180'],
  },
];

// ─── Links ────────────────────────────────────────────────────────────────

export type LinkGroup = 'programs' | 'help' | 'connect' | 'partners' | 'more';

/** Section order and headings for the public /links page. */
export const LINK_GROUPS: { id: LinkGroup; label: string }[] = [
  { id: 'programs', label: 'Programs' },
  { id: 'help', label: 'Ways to help' },
  { id: 'connect', label: 'Stay connected' },
  { id: 'more', label: 'More' },
  { id: 'partners', label: 'For partners and agencies' },
];

export interface ApprovedLink {
  id: string;
  /** How staff refer to it internally. Never published. */
  label: string;
  /** Path only. Compose with `urlFor` so the origin is never retyped. */
  path: string;
  /** Which section of the public links page it sits in. */
  group: LinkGroup;
  /** Visitor-facing label. Shown on josephcentergj.com/links. */
  publicLabel: string;
  /**
   * One visitor-facing line. Optional on purpose: a blurb is a public claim
   * about a program, so it is only filled where the claim is already a
   * verified fact in this module. The rest ship label-only until somebody who
   * owns the copy writes them — an invented blurb is exactly the kind of
   * unsourced content this module exists to keep off the site.
   */
  blurb?: string;
  /** Internal note for staff. Never published — `publishedLinks` drops it. */
  note?: string;
}

export const APPROVED_LINKS: ApprovedLink[] = [
  {
    id: 'donate',
    label: 'Donate / monthly partnership',
    path: '/donate',
    group: 'help',
    publicLabel: 'Give',
    blurb: 'Make a one-time gift or become a monthly partner.',
  },
  {
    id: 'newsletter',
    label: 'Newsletter and SMS signup',
    path: '/forms/stay-connected',
    group: 'connect',
    publicLabel: 'Get our updates',
    blurb: 'By email, by text, or both.',
    note:
      'The handoff doc lists /newsletter. That is a redirect to this path, ' +
      'not a page, and it dies if the redirect is ever pruned — so the ' +
      'canonical path is used here. The form is newsletter AND SMS, which is ' +
      'why it is not called "newsletter signup".',
  },
  {
    id: 'volunteer',
    label: 'Volunteer form',
    path: '/forms/volunteer',
    group: 'help',
    publicLabel: 'Volunteer',
  },
  {
    id: 'referral',
    label: 'Referral form',
    path: '/forms/referral',
    group: 'partners',
    publicLabel: 'Make a referral',
  },
  {
    id: 'coffee-chat',
    label: 'Coffee Chat guest application',
    path: '/media/apply',
    group: 'connect',
    publicLabel: 'Be a Coffee Chat guest',
  },
  {
    id: 'golden-girls',
    label: 'Golden Girls program page',
    path: '/programs/golden-girls',
    group: 'programs',
    publicLabel: 'Golden Girls',
    note: 'Required on any post about Golden Girls.',
  },
  {
    id: 'day-shelter',
    label: 'Day Shelter program page',
    path: '/programs/day-shelter',
    group: 'programs',
    publicLabel: 'Day Shelter',
    blurb: 'Open Tuesday through Friday, 9:00am – 1:00pm.',
  },
  {
    id: 'food-pantry',
    label: 'Food Pantry program page',
    path: '/programs/food-pantry',
    group: 'programs',
    publicLabel: 'Food Pantry',
  },
  {
    id: 'family-center',
    label: 'Family Center program page',
    path: '/programs/family-center',
    group: 'programs',
    publicLabel: 'Family Center',
  },
  {
    id: 'ifs',
    label: 'Integrated Financial Services program page',
    path: '/programs/integrated-financial-services',
    group: 'programs',
    publicLabel: 'Integrated Financial Services',
    blurb: 'Representative payee, VA fiduciary and guardianship services.',
    note: 'The slug is the full name, not "ifs".',
  },
  {
    id: 'transparency',
    label: 'Transparency',
    path: '/transparency',
    group: 'more',
    publicLabel: 'Our financials',
  },
  {
    id: 'resources',
    label: 'Resources',
    path: '/resources',
    group: 'more',
    publicLabel: 'Community resources',
  },
];

/** What the public links page is allowed to show about one destination. */
export interface PublishedLink {
  id: string;
  label: string;
  blurb?: string;
  group: LinkGroup;
  url: string;
}

/**
 * The links page payload, grouped and in `LINK_GROUPS` order.
 *
 * Built by hand rather than by spreading each link, so adding an internal
 * field to `ApprovedLink` cannot leak it: a new field is absent here until
 * somebody adds it on purpose. `note` is the reason — those lines are
 * reminders to staff about slugs and redirects, and one of them names a
 * redirect we would rather nobody leaned on.
 */
export function publishedLinks(): { group: LinkGroup; label: string; links: PublishedLink[] }[] {
  return LINK_GROUPS.map((g) => ({
    group: g.id,
    label: g.label,
    links: APPROVED_LINKS.filter((l) => l.group === g.id).map((l) => ({
      id: l.id,
      label: l.publicLabel,
      ...(l.blurb ? { blurb: l.blurb } : {}),
      group: l.group,
      url: urlFor(l.id),
    })),
  })).filter((g) => g.links.length > 0);
}

/** Patterns that must never appear in a caption. */
export interface BannedLinkPattern {
  id: string;
  /** Matched case-insensitively against the whole caption. */
  pattern: string;
  reason: string;
}

export const BANNED_LINK_PATTERNS: BannedLinkPattern[] = [
  { id: 'harness', pattern: 'harness', reason: 'Vendor terminated. Never mention or link.' },
  {
    id: 'short-link',
    pattern: 'f.mtr.cool',
    reason:
      'Shortened link with an unverifiable destination. A leftover Giving ' +
      'Tuesday short link was nearly reused.',
  },
  {
    id: 'retired-campaign-tag',
    pattern: 'campaign=giving-tuesday-2026',
    reason: 'Retired campaign tag. Never reuse.',
  },
];

export const LINK_RULES = [
  'Put the URL on its own line, with nothing after it — no trailing period.',
  'Instagram captions do not make links clickable. Say "link in bio" — the bio points at ' +
    '/links permanently, so there is nothing to update per post.',
  'Never use a shortened link unless the destination has been verified.',
  'Donate asks belong on giving posts. Celebration and thank-you posts get a "Learn more" link instead.',
] as const;

// ─── Platforms ────────────────────────────────────────────────────────────

export interface PlatformRule {
  id: Platform;
  name: string;
  hashtags: { min: number; max: number; preferred?: string };
  linkStyle: 'direct-url' | 'link-in-bio' | 'none';
  voice: string;
  /** Lines required verbatim at the end of every post. */
  signOff?: string[];
}

export const PLATFORMS: PlatformRule[] = [
  {
    id: 'facebook',
    name: 'Facebook',
    hashtags: { min: 1, max: 3 },
    linkStyle: 'direct-url',
    voice: 'Medium length, warm, full sentences.',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    hashtags: { min: 3, max: 5, preferred: '4–5' },
    linkStyle: 'link-in-bio',
    voice: 'Shorter. The first line must stand alone, because the caption truncates.',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    hashtags: { min: 5, max: 6 },
    linkStyle: 'direct-url',
    voice: 'Open with a dignity or partnership framing line, give more context, then sign off.',
    signOff: ['The Joseph Center | Grand Junction, Colorado', 'josephcentergj.com'],
  },
  {
    id: 'youtube',
    name: 'YouTube',
    hashtags: { min: 2, max: 3 },
    linkStyle: 'none',
    voice: 'Descriptions are not transcripts. One pull quote at most.',
  },
];

// ─── Hashtags ─────────────────────────────────────────────────────────────

export type HashtagGroup = 'identity' | 'theme' | 'reach' | 'scoped';

/** What each group is for. Rendered as the guidance on the cheat sheet, so the
 *  set arrives with instructions attached rather than as a word cloud. */
export const HASHTAG_GROUPS: { id: HashtagGroup; label: string; guidance: string }[] = [
  {
    id: 'identity',
    label: 'Identity',
    guidance: 'At least one on every post. This is who we are and where we are.',
  },
  {
    id: 'theme',
    label: 'Program & theme',
    guidance: 'Pick the ones the post is actually about. Two is plenty — do not stack all five.',
  },
  {
    id: 'reach',
    label: 'Reach',
    guidance: 'Optional. Adds regional discovery past Grand Junction.',
  },
  {
    id: 'scoped',
    label: 'Scoped',
    guidance: 'Only on the posts named. Using one off-topic is what makes a tag useless.',
  },
];

export interface HashtagRule {
  /** Without the leading #. Must be CamelCase. */
  tag: string;
  /** The job the tag does in a caption. */
  group: HashtagGroup;
  /** Only valid on or around a date. Needs `validUntil` so it cannot go stale
   *  — a stale #GivingTuesday was found on a 12/17 post. */
  dateBound?: boolean;
  /** ISO date. Required when dateBound. */
  validUntil?: string;
  scope?: string;
}

/** Settled 2026-12-15. Two tags were cut on the way in: #Colorado and
 *  #CommunityMatters. Both are generic — they describe no program, carry no
 *  identity, and compete against millions of unrelated posts, so they cost a
 *  character budget without returning reach. Everything below either says who
 *  we are, says what the post is about, or is pinned to an occasion. */
export const HASHTAGS: HashtagRule[] = [
  { tag: 'TheJosephCenter', group: 'identity' },
  { tag: 'GrandJunction', group: 'identity' },

  { tag: 'GoldenGirls', group: 'theme' },
  { tag: 'WomenOver50', group: 'theme' },
  { tag: 'RestoringDignity', group: 'theme' },
  { tag: 'HopeHasAnAddress', group: 'theme' },
  { tag: 'CommunityPartnership', group: 'theme' },

  { tag: 'WesternSlope', group: 'reach' },

  { tag: 'RingTheBell', group: 'scoped', scope: 'Ring the Bell posts only' },
  {
    tag: 'GivingTuesday',
    group: 'scoped',
    dateBound: true,
    validUntil: '2026-12-01',
    scope: 'Giving Tuesday itself',
  },
];

// ─── Facts ────────────────────────────────────────────────────────────────

export interface Fact {
  id: string;
  claim: string;
  confidence: Confidence;
  /** Where it was checked. A file path, a document, or a named person. */
  source: string;
  /** ISO date the source was checked. */
  verifiedOn: string;
  scope?: string;
  note?: string;
  /** For retired facts: what to use instead. */
  useInstead?: string;
}

export const FACTS: Fact[] = [
  {
    id: 'day-shelter-hours',
    claim: 'Day Shelter hours: Tuesday–Friday, 9am–1pm',
    confidence: 'verified',
    source: 'Sanity siteSettings.hours.dayShelter ("Tue – Fri", "9:00am – 1:00pm")',
    verifiedOn: '2026-12-15',
    note:
      'Editable in the Studio under Site Settings, and rendered by ' +
      'ContactSection.vue. NOT on the day-shelter program document, which has ' +
      'no hours field at all — a reasonable place to look and the wrong one. ' +
      'Beware the fallback: useSiteStore hardcodes "Mon – Sat, 8:00am – ' +
      '3:00pm", which is what the contact page shows if the Sanity fetch ' +
      'fails. See fact day-shelter-hours-fallback.',
  },
  {
    id: 'day-shelter-phone',
    claim: 'Day Shelter phone: (970) 245-4672',
    confidence: 'verified',
    source: 'Sanity siteSettings.businessContact.phone',
    verifiedOn: '2026-12-15',
    note:
      'Editable in the Studio under Site Settings. The field is ' +
      'businessContact.phone — NOT the top-level contactPhone, which is null ' +
      'and is not what SiteLayout reads.',
  },
  {
    id: 'counties',
    claim: 'Serving 16 counties of the Western Slope',
    confidence: 'verified',
    source: 'docs/brand-and-social/jc-brand-reference.md',
    verifiedOn: '2026-12-15',
    note: 'Always pair "Western Slope" with "16 counties" when being specific.',
  },
  {
    id: 'plates-served-2026',
    claim: 'More than 4,400 plates served in 2026',
    confidence: 'verified',
    source: 'Monthly stats sheet via the dashboard\u2019s Program numbers page (4,477 for March\u2013December), matching the staff year-end total; confirmed by Eric',
    verifiedOn: '2026-12-29',
    note:
      'A floor, not the full year: January and February 2026 are not in the ' +
      'sheet (staff changeover), and can only add to it. Say "more than 4,400", ' +
      'never "4,477 in 2026". Replace when January and February are found.',
  },
  {
    id: 'ht-hotline',
    claim: 'National Human Trafficking Hotline: call 1-888-373-7888 or text 233733, 24/7',
    confidence: 'verified',
    source: 'https://humantraffickinghotline.org/report-trafficking (both numbers listed exactly; advocates available 24/7)',
    verifiedOn: '2026-12-30',
    note:
      'A national line, not a Joseph Center program. If someone is in immediate ' +
      'danger, the page says to call 911. Re-check the page before reusing.',
  },
  {
    id: 'funding-model',
    claim: '100% community and foundation funded, with no government grants',
    confidence: 'verified',
    source: 'Eric (Director of Marketing & Technology)',
    verifiedOn: '2026-12-29',
    note:
      'The fact behind the funding-model wording rule. Confirmed for the ' +
      '1/6/2027 card carousel. The website carries the first half only.',
  },
  {
    id: 'guests-annually',
    claim: 'About 5,600 guests annually (2025 figures)',
    confidence: 'unverified',
    source: 'docs/brand-and-social/social-media-standards-handoff.md',
    verifiedOn: '2026-12-15',
    note:
      'No primary source located — our own documents repeat it. Needs a named ' +
      'source before it goes in a public post.',
  },
  {
    id: 'golden-girls-beds',
    claim: 'Golden Girls: 15 beds, 30% savings requirement, women 50+',
    confidence: 'unverified',
    source: 'docs/brand-and-social/social-media-standards-handoff.md',
    verifiedOn: '2026-12-15',
    scope: 'Golden Girls',
  },
  {
    id: 'ifs-success-rate',
    claim: 'IFS long-term success rate is over 98%',
    confidence: 'unverified',
    source: 'Sanity program-financial-services (howWeHelpContent)',
    verifiedOn: '2026-12-15',
    scope: 'IFS only — never applied to Golden Girls',
  },
  {
    id: 'general-operating',
    claim:
      'All gifts go to general operating expenses — meals, clothing, supplies, ' +
      'staff salaries, guest expenses; everything it takes to run JC',
    confidence: 'verified',
    source: 'Policy, per the handoff document',
    verifiedOn: '2026-12-15',
    note: 'Say this instead of any program-specific "your gift buys X" claim.',
  },
];

/** Known-wrong facts, kept so the linter can catch them coming back. */
export const RETIRED_FACTS: Fact[] = [
  {
    id: 'guests-1200',
    claim: 'About 1,200 served',
    confidence: 'retired',
    source: 'Brand guide v1.0',
    verifiedOn: '2026-12-15',
    useInstead: 'guests-annually',
  },
  {
    id: 'gg-16-beds',
    claim: 'Golden Girls: 16 beds',
    confidence: 'retired',
    source: 'Brand guide v1.0',
    verifiedOn: '2026-12-15',
    useInstead: 'golden-girls-beds',
  },
  {
    id: 'gg-20-savings',
    claim: 'Golden Girls: 20% savings requirement',
    confidence: 'retired',
    source: 'Brand guide v1.0',
    verifiedOn: '2026-12-15',
    useInstead: 'golden-girls-beds',
  },
  {
    id: 'gg-waiting',
    claim: 'About 50 women waiting',
    confidence: 'retired',
    source: 'Overused in past posts',
    verifiedOn: '2026-12-15',
    note: 'Not provably wrong, but overused. Do not cite.',
  },
  {
    id: 'day-shelter-hours-fallback',
    claim: 'Day Shelter hours: Mon – Sat, 8:00am – 3:00pm',
    confidence: 'retired',
    source: 'frontend/src/stores/useSiteStore.ts (hardcoded fallback)',
    verifiedOn: '2026-12-15',
    useInstead: 'day-shelter-hours',
    note:
      'Was a live fallback in useSiteStore, wrong by four days and five ' +
      'hours, rendered whenever the siteSettings fetch failed. Removed from ' +
      'the frontend on 2026-12-15 — the hours block now hides rather than ' +
      'showing a stale guess. Kept here so the linter still catches these ' +
      'times in a caption, since they circulated for a long while.',
  },
  {
    id: 'day-shelter-laundry',
    claim: 'Day Shelter offers laundry',
    confidence: 'retired',
    source: 'Brand guide v1.0',
    verifiedOn: '2026-12-15',
    note: 'Not currently available.',
  },
  {
    id: 'old-phone',
    claim: 'Day Shelter phone: (970) 985-6133',
    confidence: 'retired',
    source: 'Brand guide v1.0',
    verifiedOn: '2026-12-15',
    useInstead: 'day-shelter-phone',
  },
];

// ─── Weekly rhythm ────────────────────────────────────────────────────────

export interface RhythmSlot {
  day: 'Mon' | 'Tue' | 'Wed' | 'Sat';
  purpose: string;
  cta: string;
}

export const WEEKLY_RHYTHM: RhythmSlot[] = [
  { day: 'Mon', purpose: 'Reels — short on FB/IG, long on LinkedIn', cta: 'Learn more' },
  { day: 'Tue', purpose: 'Golden Girls shares and wins (graduates, events)', cta: 'Golden Girls program page' },
  { day: 'Wed', purpose: 'Awareness post', cta: 'Newsletter signup' },
  { day: 'Sat', purpose: 'Giving post', cta: 'Donate' },
];

// ─── Pre-publish checklist ────────────────────────────────────────────────

export interface ChecklistItem {
  id: string;
  text: string;
  /**
   * 'machine' — the linter can decide this with no judgement. These must not
   *   go on a printed checklist: the two failures we know about (a stale
   *   #GivingTuesday on a 12/17 post, a leftover f.mtr.cool link) both passed
   *   a human eye and are both trivially machine-detectable.
   * 'human'  — needs judgement or outside knowledge. This is the real cheat
   *   sheet, and it is short enough to remember.
   */
  check: 'machine' | 'human';
}

export const CHECKLIST: ChecklistItem[] = [
  { id: 'links-approved', text: 'Only approved URLs; no Harness, no short links, no retired campaign tags', check: 'machine' },
  { id: 'gg-link', text: 'A Golden Girls post links to the Golden Girls program page', check: 'machine' },
  { id: 'ig-link-in-bio', text: 'Instagram says "link in bio" and pastes no URL', check: 'machine' },
  { id: 'url-formatting', text: 'URL on its own line, no trailing punctuation', check: 'machine' },
  { id: 'hashtag-count', text: 'Hashtag count in range for the platform, CamelCase, nothing date-bound out of date', check: 'machine' },
  { id: 'linkedin-signoff', text: 'LinkedIn sign-off lines present', check: 'machine' },
  { id: 'terminology', text: 'No banned terminology', check: 'machine' },
  { id: 'funding-line', text: 'Funding line exact when used', check: 'machine' },
  { id: 'gift-language', text: '"Any amount" or "your gift", never "any size"', check: 'machine' },
  { id: 'retired-facts', text: 'No retired figures', check: 'machine' },

  { id: 'last-names', text: 'No last names of staff or guests', check: 'human' },
  // Volunteer photo credit rides on this item rather than adding an eighth: the
  // human list has to stay short enough to hold in your head (see the test).
  // The credit lines themselves come ready-made from the photo library page.
  { id: 'permissions', text: 'Permission confirmed for everyone named or pictured; a volunteer\'s photo is credited the way they asked', check: 'human' },
  { id: 'not-a-repeat', text: 'Not a repeat of wording used recently', check: 'human' },
  { id: 'voice', text: 'Dignified and hopeful — not a sob story, no pity, no hardship-heavy appeal', check: 'human' },
  { id: 'claims-backed', text: 'Every outcome claim is backed by a verified fact', check: 'human' },
  { id: 'public-totals', text: 'No donor names or gift amounts; any public total has Mona\'s approval', check: 'human' },
  { id: 'scheduled', text: 'Scheduled in Metricool, not left as a draft (drafts hold until ~24h before)', check: 'human' },
];

// ─── Accessors ────────────────────────────────────────────────────────────

export function urlFor(linkId: string): string {
  const link = APPROVED_LINKS.find((l) => l.id === linkId);
  if (!link) throw new Error(`Unknown link id: ${linkId}`);
  return `${SITE_ORIGIN}${link.path}`;
}

export function platformRule(id: Platform): PlatformRule {
  const rule = PLATFORMS.find((p) => p.id === id);
  if (!rule) throw new Error(`Unknown platform: ${id}`);
  return rule;
}

export function factById(id: string): Fact | undefined {
  return [...FACTS, ...RETIRED_FACTS].find((f) => f.id === id);
}

/** Facts cleared for public use. Anything unverified is withheld rather than
 *  shown with a warning — a warning next to a usable-looking number gets
 *  ignored. */
export function usableFacts(): Fact[] {
  return FACTS.filter((f) => f.confidence === 'verified');
}

/** Terminology rules settled enough to print. */
export function settledTerminology(): TermRule[] {
  return TERMINOLOGY.filter((t) => !t.unresolved);
}

/** Hashtags valid on a given date — date-bound tags drop out once expired. */
export function activeHashtags(on: Date = new Date()): HashtagRule[] {
  return HASHTAGS.filter((h) => {
    if (!h.dateBound) return true;
    if (!h.validUntil) return false;
    return new Date(`${h.validUntil}T23:59:59Z`) >= on;
  });
}

/** Live tags in one group, in declaration order. Groups with nothing live
 *  today come back empty — the cheat sheet hides those rather than printing
 *  an empty heading. */
export function hashtagsInGroup(group: HashtagGroup, on: Date = new Date()): HashtagRule[] {
  return activeHashtags(on).filter((h) => h.group === group);
}

/** Every phrase the linter should refuse, with the rule that bans it. */
export function bannedPhrases(): { phrase: string; ruleId: string; use: string }[] {
  return TERMINOLOGY.flatMap((t) =>
    t.avoid.map((phrase) => ({ phrase, ruleId: t.id, use: t.use }))
  );
}

export function checklistFor(check: 'machine' | 'human'): ChecklistItem[] {
  return CHECKLIST.filter((c) => c.check === check);
}

// ─── Brand: colours, fonts, contrast ─────────────────────────────────────
//
// For designed social cards (social-cards/, scripts/social-cards/). Kept here
// rather than in a brand.json so the cards read the same tested module as the
// cheat sheet and the caption linter. Colours from brand guide v1.0; Deep Green
// and Primary Green match the dashboard theme. Fonts are the website's own
// (frontend/src/assets/styles/main.css: --font-heading, --font-body).

export const BRAND_COLORS = {
  deep_green: '#1D5F55',
  primary_green: '#60B567',
  gold: '#CAA230',
  olive: '#6B7C3A',
  sage: '#8BA888',
  cream: '#F5F1E8',
  off_white: '#FAFAF7',
  warm_gray: '#6B6B5D',
  rust: '#C77547',
  charcoal: '#2C3531',
} as const;

export type BrandColor = keyof typeof BRAND_COLORS;

export const BRAND_FONTS = {
  /** Figures and headlines. */
  heading: { family: 'Montserrat', file: 'Montserrat.ttf' },
  /** Labels, taglines, footers. */
  body: { family: 'Open Sans', file: 'OpenSans.ttf' },
} as const;

/** WCAG relative luminance of a #RRGGBB colour. */
export function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two #RRGGBB colours, e.g. 6.61. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  const hi = Math.max(la, lb), lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Minimum contrast for text on a card. WCAG AA: 4.5:1 for ordinary text,
 * 3:1 for large text. "Large" is 48 px and up here — stricter than WCAG's
 * 24 px, because a card is read at thumbnail size on a phone, where a 1080 px
 * card shrinks to roughly a third.
 */
export const LARGE_TEXT_PX = 48;
export const MIN_TEXT_PX = 32;

export function contrastFloor(fontPx: number): number {
  return fontPx >= LARGE_TEXT_PX ? 3 : 4.5;
}
