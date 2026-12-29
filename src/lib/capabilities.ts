/**
 * What each Okta group is allowed to do.
 *
 * Imported by BOTH the SPA (to render nav and guard routes) and the Netlify
 * Functions (to enforce it). One table, so the menu and the API can never
 * disagree about who may do what — a nav item that hides a page whose endpoint
 * still answers is not access control.
 *
 * Membership lives in Okta and nowhere else. There are deliberately no
 * per-user overrides: the moment access can be granted outside a group, the
 * directory stops being the answer to "who can do this" and the whole thing
 * becomes unmaintainable.
 *
 * Group names are matched case-insensitively against the token's `groups`
 * claim, which now carries every group the user belongs to.
 */

export type Capability =
  | 'myCard'     // own staff card and quote — every signed-in staff member
  | 'links'      // quick links
  | 'support'    // raise a support request
  | 'analytics'  // site analytics
  | 'content'    // blog, newsletter and post-building tools (in progress)
  | 'postBrief'  // send in a story, photos and video for a social post — everyone
  | 'staffAdmin'  // edit anyone's public staff details, create cards
  | 'reconcileMutes' // silence a row in the weekly staff report — Web Developer only
  | 'submissions' // the form inbox — which forms is decided per form, below
  | 'formsAdmin'  // open, close and edit the seasonal forms
  | 'letterQueue' // work through Mona's year-end letters
  | 'taxData'     // year-end giving totals for acknowledgments and the 990
  | 'banners'     // the site-wide notice: closures, hours, announcements
  | 'newsletter'  // build the monthly newsletter
  | 'programStats' // the year's program numbers, totalled from the monthly stats sheet
  | 'coffeeChatInvite' // invite someone to apply as a Coffee Chat guest
  | 'billing'    // invoices, admin only
  | 'duties'     // read the recurring marketing duties list
  | 'dutiesEdit' // change a duty's status — Web Developer only for now
  | 'access';    // who can reach what — Web Developer only

export const ADMIN_GROUP = 'jc-dashboard-admins';

/**
 * Who may read each form's submissions.
 *
 * Per form rather than one blanket "submissions" permission, because these are
 * not equally sensitive: an event RSVP is a name and a party size, while a
 * personal-letter request is a home address and a coffee chat application asks
 * about legal matters and difficult subjects. Someone who needs the RSVP list
 * has no business reading either of the others.
 *
 * Referrals are deliberately absent: that form is an embedded CaseMgr iframe,
 * so those submissions never reach this system and there is nothing here to
 * show or to protect. The referral_submissions table predates that decision and
 * has never had a row written to it.
 *
 * These are starting assignments based on who does the work today — worth
 * confirming with Mona, and cheap to change, since this table is the only place
 * it is written down.
 */
export type FormId =
  | 'contact' | 'volunteers' | 'volunteers-past' | 'events' | 'letters'
  | 'coffee-chat' | 'seasonal' | 'subscribers';

/**
 * Web Developer is on every form.
 *
 * Deliberately a separate group from jc-dashboard-admins rather than the same
 * one doing double duty: "can fix the site" and "should read everyone's
 * submissions" are different claims, and folding them together would have made
 * every future admin a reader of the letter and Coffee Chat queues as a side
 * effect of being able to see the invoices. Admins get the two inboxes that are
 * general business — the contact form and volunteers — and everything else is
 * granted to the person who actually does that work.
 */
const DEV = 'Web Developer';

/**
 * 'Executive Assistant' is deliberately absent from every list below.
 *
 * The role is vacant — the person who held it moved to Social Media & Content —
 * and a group with no members is a grant waiting to be handed to whoever is
 * hired, by a person doing onboarding rather than by anyone deciding. Left in
 * place it would have given a new assistant the letter queue (home addresses),
 * the Coffee Chat inbox, the seasonal forms and the site banner on their first
 * day, as a side effect of a group name nobody re-read.
 *
 * So when the role is filled, add the group back to the lists the job actually
 * needs. Removed: events, letters, coffee-chat, seasonal and subscribers here,
 * plus content, banners and newsletter in RULES. Nothing was orphaned by taking
 * it out — every one of those lists kept another owner, which is the check to
 * repeat if a group is ever removed again.
 */

export const FORM_ACCESS: Record<FormId, string[]> = {
  // The general inbox, so the people who answer the phone and the door can see
  // it. All three director groups are named rather than left to ADMIN_GROUP:
  // Mona and Shawna happen to be dashboard admins today, and access to the
  // general inbox should not quietly depend on that staying true.
  contact: [DEV, ADMIN_GROUP, 'Executive Director', 'Operational Director', 'Director', 'Front Desk'],
  // The Operational Director manages the volunteers.
  volunteers: [DEV, ADMIN_GROUP, 'Operational Director', 'Social Media & Content'],
  // The archived applications from the previous site's form. Same people,
  // same purpose, so the same groups read them.
  'volunteers-past': [DEV, ADMIN_GROUP, 'Operational Director', 'Social Media & Content'],
  events: [DEV, 'Operational Director', 'Social Media & Content'],
  // Mona's queue.
  letters: [DEV, 'Executive Director'],
  // Guest applications for the podcast — booked and coordinated by the people
  // who make the episodes.
  'coffee-chat': [DEV, 'Social Media & Content'],
  seasonal: [DEV, 'Operational Director', 'Event Coordinator'],
  subscribers: [DEV, 'Social Media & Content'],
};

/** '*' means every authenticated staff member. */
// Exported so the Access page can show the rules rather than restate them.
// A second copy of this table written out for display is a copy that will
// eventually disagree with the one being enforced.
export const RULES: Record<Capability, string[] | '*'> = {
  myCard: '*',
  links: '*',
  support: '*',
  // Deliberately not everyone. Site performance is the concern of the people
  // who act on it.
  analytics: [ADMIN_GROUP, 'Social Media & Content'],
  content: [DEV, ADMIN_GROUP, 'Social Media & Content'],
  // Everyone. The stories worth posting happen at the front desk, in the
  // pantry and at the shelter, to staff who will never open the blog tools —
  // the point of the brief is to reach them. Working the queue of briefs is
  // `content`; sending one is not.
  postBrief: '*',
  // Its own capability rather than folding into billing, so onboarding can be
  // delegated later without also handing over the invoices.
  staffAdmin: [ADMIN_GROUP],
  /**
   * Deciding that a row in the weekly report is fine as it is.
   *
   * Narrower than staffAdmin on purpose, the same way dutiesEdit is narrower
   * than duties. Editing a card is ordinary administration; silencing a
   * discrepancy is a judgement about what the report is allowed to stop
   * saying, and it is made on behalf of the one person who reads that report
   * every Monday. Someone else clearing a row they believed was settled would
   * remove the only signal that anybody is watching.
   *
   * It takes nothing away: a card with no account, or a card deliberately off
   * the website, is still labelled as such for every admin who opens the page.
   * What is restricted is turning the label off.
   */
  reconcileMutes: [DEV],
  // Derived, never hand-maintained: anyone who can read at least one form can
  // reach the page, and the page then shows only the forms they may read. A
  // separately written union here would drift the first time a form is added.
  submissions: [...new Set(Object.values(FORM_ACCESS).flat())],
  // Editing a form is a bigger action than reading its submissions — it changes
  // what the public sees — so it is not simply "whoever can read `seasonal`".
  // The Event Coordinator runs Angel Tree and needs to open and close it.
  formsAdmin: [DEV, ADMIN_GROUP, 'Operational Director', 'Event Coordinator'],
  // Exactly the people who may read the letter requests — the queue is the same
  // data with somewhere to record that a letter got written. Derived from that
  // list rather than restated, so the two can never disagree.
  letterQueue: FORM_ACCESS.letters,
  // Financial, so it sits with billing rather than with the form inboxes.
  taxData: [DEV, ADMIN_GROUP, 'Executive Director'],
  // Posting to the front page of the site is not a front-desk task, even for
  // something urgent — this stays with the people accountable for what the
  // organization says publicly.
  banners: [DEV, ADMIN_GROUP, 'Operational Director'],
  // Same people who write the blog — it is the same job, done monthly.
  newsletter: [DEV, ADMIN_GROUP, 'Social Media & Content'],
  // Counts only, no names: the same numbers the newsletter and grant reports
  // quote. Leadership sees it because the directors are the ones who keep the
  // monthly sheet consistent, and the page tells them what to tidy.
  programStats: [DEV, ADMIN_GROUP, 'Executive Director', 'Operational Director', 'Director', 'Social Media & Content'],
  // Deliberately NOT derived from FORM_ACCESS['coffee-chat'], though the two
  // overlap. Reading a guest application and inviting someone to make one are
  // different acts: the first is inbox work, the second sends mail to a person
  // outside the organization, signed in the sender's own name, with their
  // address as the reply-to. That is the organization speaking to a stranger,
  // so leadership holds it — the three director groups — plus the people who
  // make the episodes.
  //
  // Written out rather than derived from FORM_ACCESS['coffee-chat'] because the
  // two are meant to be able to differ, even where they agree today.
  coffeeChatInvite: [DEV, 'Executive Director', 'Operational Director', 'Director', 'Social Media & Content'],
  billing: [ADMIN_GROUP],
  // Reaching the page. WHICH rows are visible is decided per row by the duty's
  // access_group, which is data rather than code — so this list must contain
  // every group that appears as an access_group in the seed file. The seeding
  // script fails if the data names a group that is missing here, because a duty
  // assigned to a group that cannot open the page is invisible to everyone but
  // an admin and nothing would otherwise say so.
  //
  // Social Media & Content is who the list is for. The other three are there so
  // leadership and the events side can look without having to ask.
  duties: [DEV, ADMIN_GROUP, 'Social Media & Content', 'Event Coordinator'],
  // Changing a duty's status. Deliberately narrower than reading it: the list
  // is settling who owns what, and until that conversation has happened the
  // statuses are one person's record rather than a shared scratchpad.
  dutiesEdit: [DEV],
  // Deliberately the narrowest rule in the file, and deliberately NOT the admin
  // group. This page is the map of who can reach what; showing it to everyone
  // who administers the dashboard would hand them a survey of every inbox and
  // every group in the directory, which is a different thing from being able to
  // use the dashboard.
  access: [DEV],
};

/**
 * What each capability is for, in the words a person would use.
 *
 * Lives here rather than beside the page that shows it, for the same reason
 * RULES does: this is the second half of the same table. It was previously
 * declared inside admin-access.ts, where it silently fell three keys behind the
 * Capability union — `duties`, `dutiesEdit` and `coffeeChatInvite` had no label
 * at all, so the Access page listed them blank. Typed Record<Capability, …>
 * here means adding a capability without describing it does not compile.
 *
 * Phrased in the third person ("their own card"), because both readers are
 * looking at someone else: the Access page asks who can do this, and the
 * Request Access form asks what someone is missing.
 */
export const CAPABILITY_LABELS: Record<Capability, string> = {
  myCard: 'Their own staff card and quote',
  links: 'Quick links',
  support: 'Raise a support request',
  analytics: 'Site analytics',
  content: 'Blog and post-building tools',
  postBrief: 'Send in a story, photos and video for social media',
  staffAdmin: 'Edit anyone\u2019s staff card; create and remove cards',
  reconcileMutes: 'Silence a row in the weekly staff report',
  submissions: 'The form inbox (which forms is decided per form)',
  formsAdmin: 'Open, close and edit the seasonal forms',
  letterQueue: 'Work through Mona\u2019s year-end letters',
  taxData: 'Year-end giving totals, donor list and exports',
  banners: 'The site-wide notice banner',
  newsletter: 'Build the monthly newsletter',
  programStats: 'The year\u2019s program numbers from the monthly stats sheet',
  coffeeChatInvite: 'Invite someone to apply as a Coffee Chat guest',
  duties: 'The recurring marketing duties list',
  dutiesEdit: 'Change a duty\u2019s status',
  billing: 'Invoices and payment method',
  access: 'The access map \u2014 who can reach what',
};

const norm = (s: string) => s.trim().toLowerCase();

export function hasCapability(groups: string[] | undefined, capability: Capability): boolean {
  const rule = RULES[capability];
  if (rule === '*') return true;
  if (!groups?.length) return false;
  const mine = new Set(groups.map(norm));
  return rule.some((g) => mine.has(norm(g)));
}

export function isAdmin(groups: string[] | undefined): boolean {
  return !!groups?.some((g) => norm(g) === norm(ADMIN_GROUP));
}

/** Whether these groups may read one particular form's submissions. */
export function canSeeForm(groups: string[] | undefined, form: FormId): boolean {
  const allowed = FORM_ACCESS[form];
  if (!allowed || !groups?.length) return false;
  const mine = new Set(groups.map(norm));
  return allowed.some((g) => mine.has(norm(g)));
}

/** Every form these groups may read, in the order declared above. */
export function formsFor(groups: string[] | undefined): FormId[] {
  return (Object.keys(FORM_ACCESS) as FormId[]).filter((f) => canSeeForm(groups, f));
}

/**
 * The capabilities these groups do NOT unlock — what the Request Access grid
 * offers. Capabilities granted to everyone ('*') can never appear here, so the
 * grid cannot offer something the person already has.
 *
 * `access` is excluded deliberately. It is the map of every inbox and group in
 * the directory, it is granted to one person on purpose, and listing it as a
 * tick box invites a request that will always be declined.
 */
export function requestableCapabilities(groups: string[] | undefined): Capability[] {
  return (Object.keys(RULES) as Capability[])
    .filter((c) => c !== 'access' && !hasCapability(groups, c));
}

/** Which groups would grant this capability — what the request email needs. */
export function grantedBy(capability: Capability): string[] | '*' {
  return RULES[capability];
}

/** Every capability the given groups unlock — handy for debugging and /whoami. */
export function capabilitiesFor(groups: string[] | undefined): Capability[] {
  return (Object.keys(RULES) as Capability[]).filter((c) => hasCapability(groups, c));
}
