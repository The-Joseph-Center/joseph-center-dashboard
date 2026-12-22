import { renderShell, wrapText, h1, p, muted, button, escapeHtml, BRAND } from './email-shared.ts';
import { VOLUNTEER_RECOGNIZABLE, VOLUNTEER_CHILDREN, type VolunteerSend } from '../../../src/lib/volunteerUpload.ts';
import { SHOT_CATEGORIES } from '../../../src/lib/photoLibrary.ts';
// NOTE: the '.ts' extensions keep this template importable by `node --test`.

/**
 * The email the content team gets when a volunteer photographer sends photos.
 * Nothing is usable until someone reviews it, so the email's job is to get it
 * reviewed: who sent what, what they told us about consent, and one button.
 */
export interface VolunteerBatchVars {
  batchId: number;
  volunteer: string;
  send: VolunteerSend;
  fileCount: number;
  failed: boolean;
  reviewUrl: string;
}

const label = (list: readonly { value: string; label: string }[], v: string) => list.find((o) => o.value === v)?.label ?? v;

export function volunteerBatchEmail(v: VolunteerBatchVars) {
  const cat = SHOT_CATEGORIES.find((c) => c.id === v.send.category)?.folder ?? v.send.category;
  const files = `${v.fileCount} file${v.fileCount === 1 ? '' : 's'}`;
  const subject = v.failed
    ? `[Photos #${v.batchId}] From ${v.volunteer} — could not be filed`
    : `[Photos #${v.batchId}] ${files} from ${v.volunteer} — ${cat}, waiting for review`;
  const lead = v.failed
    ? 'Saved, but the files could not be put in their review folder. They are safe in Incoming uploads in the shared drive.'
    : 'Nothing reaches the photo library until someone reviews it.';
  const rows: [string, string][] = [
    ['Of', cat],
    ['Taken', v.send.takenOn],
    ['What was happening', v.send.about || '—'],
    ['Recognizable people', label(VOLUNTEER_RECOGNIZABLE, v.send.recognizable)],
    ['Children', label(VOLUNTEER_CHILDREN, v.send.children)],
  ];
  const bodyHtml = [
    h1(`${files} from ${v.volunteer}`),
    p(escapeHtml(lead)),
    rows.map(([k, val]) =>
      `<p style="margin:0 0 10px 0;font-size:14px;line-height:1.5;"><span style="display:block;color:${BRAND.textMuted};">${escapeHtml(k)}</span>` +
      `<span style="white-space:pre-wrap;">${escapeHtml(val)}</span></p>`).join('\n'),
    button('Review them', v.reviewUrl),
    muted('What a volunteer says about consent is what they told us, not clearance. The review asks again.'),
  ].join('\n');
  const text = wrapText([
    `${files.toUpperCase()} FROM ${v.volunteer.toUpperCase()}`, '', lead, '',
    ...rows.map(([k, val]) => `${k}: ${val}`), '', `Review them: ${v.reviewUrl}`,
  ].join('\n'));
  return { subject, html: renderShell({ previewText: lead, bodyHtml, bannerLabel: 'Volunteer photos' }), text };
}
