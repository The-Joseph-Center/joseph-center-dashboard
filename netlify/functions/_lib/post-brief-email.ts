import { renderShell, wrapText, h1, p, muted, button, escapeHtml, escapeAttr, BRAND } from './email-shared.ts';
import type { AnswerLine } from '../../../src/lib/postBriefQueue.ts';
import type { CoffeeChatHandoff, Postability } from '../../../src/lib/postBrief.ts';
// NOTE: the '.ts' extensions are load-bearing — they keep this template
// importable by `node --test`. esbuild resolves them either way.

/**
 * The email the content team gets when a story arrives from "Send a story".
 *
 * One email per brief, sent the moment it is filed, because a story is
 * timely: a post about Tuesday's event is worth less every day it waits.
 * It says first whether the brief can be posted as it is, so someone reading
 * it on a phone knows whether there is anything to check before they get to a
 * desk. The whole brief follows, so a post can be planned from the email
 * alone, and Reply reaches the person who sent it.
 *
 * Internal only — it goes to the content team, never outside.
 */
export interface NewBriefVars {
  id: number;
  /** Where it landed. `failed` means saved, but its photos were not filed. */
  state: 'ready' | 'hold' | 'failed';
  /** The brief's folder label, e.g. "2026-12-18 · Day Shelter · Dee · milestone · #42". */
  title: string;
  sender: string;
  postability: Postability;
  lines: AnswerLine[];
  mediaCount: number;
  coffeeChat: CoffeeChatHandoff | null;
  folderUrl: string | null;
  queueUrl: string;
}

const STATUS: Record<NewBriefVars['state'], { subject: string; lead: string; color: string }> = {
  ready: { subject: 'ready to post', lead: 'Ready to post. Nothing needs checking first.', color: BRAND.primary },
  hold: { subject: 'on hold, check first', lead: 'On hold. Something needs checking before this can go out:', color: '#a85a1f' },
  failed: {
    subject: 'photos not filed',
    lead: 'Saved, but its photos could not be filed. They are safe in Incoming uploads. Use "Try filing again" in the queue.',
    color: '#9b1c1c',
  },
};

const who = (email: string) => email.split('@')[0] ?? email;

function coffeeLine(c: CoffeeChatHandoff, sender: string): string {
  switch (c.status) {
    case 'invite': return `Coffee Chat: ${c.name} (${c.connection}) said yes. The queue has a filled-in invitation ready to send.`;
    case 'needs-contact': return `Coffee Chat: ${c.name} said yes, but no email came with it. Ask ${who(sender)} for one.`;
    case 'ask-first': return `Coffee Chat: ${who(sender)} can ask ${c.name} whether they would come on.`;
  }
}

export function newBriefEmail(v: NewBriefVars) {
  const s = STATUS[v.state];
  const subject = `[Story #${v.id}] ${v.title.replace(/ · #\d+$/, '')} — ${s.subject}`;
  const files = v.mediaCount ? `${v.mediaCount} file${v.mediaCount === 1 ? '' : 's'}` : 'no photos';
  const reasons = v.state === 'failed' ? [] : v.postability.reasons;
  const coffee = v.coffeeChat ? coffeeLine(v.coffeeChat, v.sender) : null;

  const answersHtml = v.lines.map((l) =>
    `<p style="margin:0 0 12px 0;font-size:14px;line-height:1.5;">` +
    `<span style="display:block;color:${BRAND.textMuted};">${escapeHtml(l.prompt)}</span>` +
    `<span style="color:${BRAND.textBody};white-space:pre-wrap;">${escapeHtml(l.value)}</span></p>`
  ).join('\n');

  const bodyHtml = [
    h1(`New story from ${who(v.sender)}`),
    p(`<strong>${escapeHtml(v.title)}</strong><br><span style="color:${BRAND.textMuted};font-size:14px;">${files}</span>`),
    p(`<strong style="color:${s.color};">${escapeHtml(s.lead)}</strong>`),
    reasons.length
      ? `<ul style="margin:0 0 16px 0;padding-left:20px;font-size:15px;line-height:1.55;">${reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`
      : '',
    coffee ? p(escapeHtml(coffee)) : '',
    button('Open the Story queue', v.queueUrl),
    v.folderUrl ? p(`<a href="${escapeAttr(v.folderUrl)}" style="color:${BRAND.primary};">Open the photos folder</a>`) : '',
    `<h2 style="font-size:16px;margin:24px 0 12px 0;color:${BRAND.textBody};">The brief</h2>`,
    answersHtml,
    muted(`Reply to this email to reach ${escapeHtml(v.sender)}.`),
  ].filter(Boolean).join('\n');

  const text = wrapText([
    `NEW STORY FROM ${who(v.sender).toUpperCase()}`,
    '',
    v.title,
    files,
    '',
    s.lead,
    ...reasons.map((r) => `  - ${r}`),
    ...(coffee ? ['', coffee] : []),
    '',
    `Story queue: ${v.queueUrl}`,
    ...(v.folderUrl ? [`Photos: ${v.folderUrl}`] : []),
    '',
    'THE BRIEF',
    '',
    ...v.lines.flatMap((l) => [l.prompt, `  ${l.value.replace(/\n/g, '\n  ')}`, '']),
    `Reply to this email to reach ${v.sender}.`,
  ].join('\n'));

  return {
    subject,
    html: renderShell({ previewText: s.lead, bodyHtml, bannerLabel: 'Story queue', bannerColor: s.color }),
    text,
  };
}
