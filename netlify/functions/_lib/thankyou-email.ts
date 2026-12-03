import {
  renderShell, wrapText, h1, p, muted, signature, formatCurrency, escapeHtml, BRAND,
} from './email-shared.ts';
// The '.ts' is load-bearing — see the note in coffee-chat-invite-email.ts.

/**
 * A year-end thank-you to someone who gave through an outside giving platform.
 *
 * Three things this deliberately is not:
 *
 * 1. **Not an ask.** Colorado Gives' own donor appreciation guide is blunt
 *    about it — "Including an additional donation request in the thank-you
 *    message can make it feel disingenuous" — and the organization's own
 *    position is the same. There is no button, no link to the donate page, and
 *    no suggestion of giving again. If a future edit adds one, it stops being
 *    this email.
 *
 * 2. **Not a per-gift acknowledgment.** The guide says thank within two days.
 *    These gifts are months old, so pretending to be prompt would be worse
 *    than owning the delay. It thanks someone for their giving across the
 *    year, which is a thing December is actually for.
 *
 * 3. **Not a newsletter signup.** These addresses came from a donation
 *    record, not from anyone opting in — the platform's own mailing-list
 *    consent columns are blank on every row of the 2026 export. Using the
 *    address to thank someone for the gift they made is a different act from
 *    adding them to a list, and the email says so plainly so the recipient
 *    knows which one happened.
 */

export interface ThankYouVars {
  /** What follows "Hi". Empty falls back to a greeting with no name. */
  greetingName: string;
  giftCount: number;
  totalCents: number;
  /** Calendar year the giving falls in, for the opening line. */
  year: number;
  /** Where they gave — "Colorado Gives", for example. */
  channelLabel: string;
  /**
   * The middle paragraph, about what the year's giving went to.
   *
   * Passed in rather than written here because only the organization knows
   * what is true this year, and a thank-you with invented specifics in it is
   * worse than a general one.
   */
  message: string;
  senderName: string;
  senderTitle?: string | null;
}

export const DEFAULT_THANKYOU_MESSAGE =
  'Gifts like yours go to the ordinary, unglamorous things that keep our doors ' +
  'open — meals, supplies, utilities, and staff who are there when somebody ' +
  'walks in needing help. It is not dramatic work, but it is steady, and you ' +
  'made it possible this year.';

/** "your gift of $50" / "your three gifts totalling $150 this year" */
function giftPhrase(count: number, totalCents: number): string {
  const amount = formatCurrency(totalCents);
  if (count <= 1) return `your gift of ${amount}`;
  const words = ['', '', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const n = count < words.length ? words[count] : String(count);
  return `your ${n} gifts, totalling ${amount}`;
}

export function thankYouEmail(v: ThankYouVars) {
  const subject = `Thank you — from ${BRAND.name}`;
  const greeting = v.greetingName ? `Hi ${v.greetingName},` : 'Hello,';
  const phrase = giftPhrase(v.giftCount, v.totalCents);
  const channel = v.channelLabel;

  const previewText = `No ask — just a thank-you for your giving this year.`;

  const bodyHtml = [
    h1('Thank you'),
    p(`${escapeHtml(greeting)}`),
    p(
      `You gave to ${escapeHtml(BRAND.name)} through ${escapeHtml(channel)} this year — ` +
      `${escapeHtml(phrase)}. Thank you.`
    ),
    p(
      `When you gave, ${escapeHtml(channel)} sent you an automatic receipt, and that is ` +
      `likely the only thing you have heard from us. That is our oversight rather than ` +
      `theirs, and this is us putting it right before the year ends.`
    ),
    p(escapeHtml(v.message)),
    p(
      `There is no ask in this email, and we have not added you to any mailing list. ` +
      `We just did not want ${escapeHtml(String(v.year))} to close without saying thank you properly.`
    ),
    signature({ name: v.senderName, title: v.senderTitle ?? undefined }),
    muted(
      `You are receiving this once, because you gave to ${escapeHtml(BRAND.name)} through ` +
      `${escapeHtml(channel)} in ${escapeHtml(String(v.year))}. ` +
      `${escapeHtml(BRAND.name)} · ${escapeHtml(BRAND.address1)} · ${escapeHtml(BRAND.phone)}`
    ),
  ].join('\n');

  const text = [
    greeting,
    '',
    `You gave to ${BRAND.name} through ${channel} this year — ${phrase}. Thank you.`,
    '',
    `When you gave, ${channel} sent you an automatic receipt, and that is likely the only`,
    `thing you have heard from us. That is our oversight rather than theirs, and this is`,
    `us putting it right before the year ends.`,
    '',
    v.message,
    '',
    `There is no ask in this email, and we have not added you to any mailing list. We just`,
    `did not want ${v.year} to close without saying thank you properly.`,
    '',
    v.senderName,
    ...(v.senderTitle ? [v.senderTitle] : []),
    BRAND.name,
    '',
    `You are receiving this once, because you gave to ${BRAND.name} through ${channel} in ${v.year}.`,
    `${BRAND.name} · ${BRAND.address1} · ${BRAND.phone}`,
  ].join('\n');

  return {
    subject,
    html: renderShell({ previewText, bodyHtml: wrapText(bodyHtml) }),
    text,
  };
}
