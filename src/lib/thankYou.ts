/**
 * Turning a ledger of gifts into a list of people to thank.
 *
 * Pure: no DOM, no network, no database. The browser uses it to show who would
 * be written to before anything is sent, and the function uses the same code
 * to decide who actually is — so the preview cannot disagree with the send.
 *
 * The hard part is not the grouping, it is deciding who is reachable. A
 * Colorado Gives export hands over an address for every single gift, including
 * the anonymous ones, and those addresses are not all real. All 29 anonymous
 * gifts in the 2026 file carry the literal string `anonymous` in the email
 * column — not an address at all, no `@` in it. Sending there achieves
 * nothing; counting them as recipients would overstate the reach of the whole
 * exercise by 14% and the money by $880.
 *
 * In src/lib rather than netlify/functions/_lib because modules there import
 * each other without file extensions, which `node --test` cannot resolve.
 */

export interface GiftLike {
  donorEmail: string;
  donorName: string;
  grossCents: number;
  givenAt: number;
  anonymous?: boolean;
}

export interface Recipient {
  /** Lowercased, trimmed. The identity key, and what gets written to. */
  email: string;
  /** Best available display name. */
  name: string;
  /** What goes after "Hi" — empty when we have nothing trustworthy. */
  greetingName: string;
  giftCount: number;
  totalCents: number;
  firstAt: number;
  lastAt: number;
  anonymous: boolean;
}

export interface SkippedGroup {
  reason: 'no-email' | 'unreachable-address' | 'already-thanked';
  count: number;
  giftCount: number;
  totalCents: number;
  /** A redacted sample, for a screen that must not print donor addresses. */
  sample: string[];
}

export interface BuildResult {
  recipients: Recipient[];
  skipped: SkippedGroup[];
}

/**
 * Is this something an email can actually be delivered to?
 *
 * Deliberately stricter than the donation form's check. That one errs toward
 * accepting, because refusing a donor's gift over a typo is far worse than
 * storing a bad address. Here the cost runs the other way: an unsendable
 * address in the list is a recipient who is counted and never reached.
 *
 * Requires a local part, a domain with a dot, and a TLD of at least two
 * letters — which is what rejects the bare `anonymous` the platform writes
 * for an anonymous gift.
 */
export function isReachable(email: string): boolean {
  const e = email.trim().toLowerCase();
  if (!e || e.length > 254) return false;
  if (/\s/.test(e)) return false;
  const at = e.indexOf('@');
  if (at <= 0 || at !== e.lastIndexOf('@')) return false;
  const local = e.slice(0, at);
  const domain = e.slice(at + 1);
  if (!local || !domain) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(domain);
}

/** Redacts an address for a screen or a log: `ab***@example.com`. */
export function redactEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 1) return '***';
  return `${email.slice(0, Math.min(2, at))}***${email.slice(at)}`;
}

/**
 * The name to put after "Hi".
 *
 * Returns '' rather than guessing when the name is a placeholder or looks like
 * an address, because "Hi Anonymous," and "Hi ," are both worse than a
 * greeting with no name in it. The caller is expected to have a fallback
 * opening line for that case.
 */
export function greetingNameFor(fullName: string): string {
  const n = fullName.trim().replace(/\s+/g, ' ');
  if (!n) return '';
  if (/@/.test(n)) return '';
  const first = n.split(' ')[0]!;
  if (/^(anonymous|anon|n\/?a|none|unknown|test)$/i.test(first)) return '';
  // ALL CAPS names are common in these exports and shout in a greeting.
  if (first.length > 1 && first === first.toUpperCase() && /^[A-Z'-]+$/.test(first)) {
    return first[0] + first.slice(1).toLowerCase();
  }
  return first;
}

function bestName(gifts: GiftLike[]): string {
  // The most recent non-placeholder name wins: people correct their own
  // spelling over time, and the latest is the one they chose last.
  const sorted = [...gifts].sort((a, b) => b.givenAt - a.givenAt);
  for (const g of sorted) {
    const n = (g.donorName || '').trim();
    if (n && !/^anonymous\b/i.test(n)) return n.replace(/\s+/g, ' ');
  }
  return (sorted[0]?.donorName || '').trim();
}

export interface BuildOptions {
  /** Lowercased emails already thanked for this campaign. */
  alreadyThanked?: Iterable<string>;
  /** Drop gifts marked anonymous even when their address is reachable. */
  excludeAnonymous?: boolean;
}

export function buildRecipients(gifts: GiftLike[], opts: BuildOptions = {}): BuildResult {
  const done = new Set(
    [...(opts.alreadyThanked ?? [])].map((e) => e.trim().toLowerCase())
  );

  const groups = new Map<string, GiftLike[]>();
  const noEmail: GiftLike[] = [];
  const unreachable = new Map<string, GiftLike[]>();

  for (const g of gifts) {
    const email = (g.donorEmail || '').trim().toLowerCase();
    if (!email) { noEmail.push(g); continue; }
    if (!isReachable(email)) {
      const list = unreachable.get(email) ?? [];
      list.push(g); unreachable.set(email, list);
      continue;
    }
    if (opts.excludeAnonymous && g.anonymous) {
      const list = unreachable.get(email) ?? [];
      list.push(g); unreachable.set(email, list);
      continue;
    }
    const list = groups.get(email) ?? [];
    list.push(g); groups.set(email, list);
  }

  const recipients: Recipient[] = [];
  const already: GiftLike[] = [];
  const alreadyEmails = new Set<string>();

  for (const [email, list] of groups) {
    if (done.has(email)) {
      already.push(...list);
      alreadyEmails.add(email);
      continue;
    }
    const name = bestName(list);
    recipients.push({
      email,
      name,
      greetingName: greetingNameFor(name),
      giftCount: list.length,
      totalCents: list.reduce((s, g) => s + g.grossCents, 0),
      firstAt: Math.min(...list.map((g) => g.givenAt)),
      lastAt: Math.max(...list.map((g) => g.givenAt)),
      anonymous: list.every((g) => g.anonymous === true),
    });
  }

  // Largest giving first: if a send is ever cut short, it should be cut at the
  // bottom.
  recipients.sort((a, b) => b.totalCents - a.totalCents || a.email.localeCompare(b.email));

  const skipped: SkippedGroup[] = [];
  const push = (reason: SkippedGroup['reason'], list: GiftLike[], keys: string[]) => {
    if (!list.length) return;
    skipped.push({
      reason,
      count: keys.length,
      giftCount: list.length,
      totalCents: list.reduce((s, g) => s + g.grossCents, 0),
      sample: keys.slice(0, 3).map(redactEmail),
    });
  };
  push('no-email', noEmail, []);
  push('unreachable-address', [...unreachable.values()].flat(), [...unreachable.keys()]);
  push('already-thanked', already, [...alreadyEmails]);

  return { recipients, skipped };
}

/** Totals for the preview line, computed from the same list that gets sent. */
export function summarizeRecipients(rs: Recipient[]) {
  return {
    people: rs.length,
    gifts: rs.reduce((s, r) => s + r.giftCount, 0),
    totalCents: rs.reduce((s, r) => s + r.totalCents, 0),
    withoutGreetingName: rs.filter((r) => !r.greetingName).length,
  };
}
