/**
 * The community-friend email, with a correction line on the front.
 *
 * On Dec 1 2026 the donor version ("Thank you, today and every day") was sent
 * to the community-friend segment by mistake — 110 people were thanked for a
 * gift they had not made. It cannot be recalled, and a standalone apology
 * would be a third email in one evening for a mix-up that does not warrant
 * one. So the correction rides on the front of the email those people were
 * always going to receive, which also gets them the ask they never got.
 *
 * Run: node scripts/draft-giving-tuesday-correction.ts [out-dir]
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { blankCampaign, reviewCampaign, variantSpec, type CampaignEmail } from '../netlify/functions/_lib/campaign-email.ts';
import { campaignHtml, campaignText } from '../netlify/functions/_lib/newsletter-html.ts';
import { CAMPAIGN as ORIGINAL } from './draft-giving-tuesday-2026.ts';

const SHAPE = 'community-friend';

const CORRECTION =
  'If a thank-you note from us landed in your inbox a little earlier this evening, it was meant for our donors and reached you by mistake. Apologies for the mix-up — here is the note we meant to send you.';

const BODY = [CORRECTION, ORIGINAL.variants[SHAPE]!.body].join('\n\n');

const CAMPAIGN: CampaignEmail = {
  ...blankCampaign('giving-tuesday-2026-correction', 'Giving Tuesday 2026 — community friend (corrected)'),
  sendDate: '2026-12-01',
  link: ORIGINAL.link,
  buttonLabel: ORIGINAL.buttonLabel,
  closingNote: ORIGINAL.closingNote,
  variants: {
    ...blankCampaign('giving-tuesday-2026-correction').variants,
    [SHAPE]: {
      subject: ORIGINAL.variants[SHAPE]!.subject,
      previewText: ORIGINAL.variants[SHAPE]!.previewText,
      body: BODY,
    },
  },
};

function main() {
  const outDir = process.argv[2] ?? join('..', 'docs', 'giving-tuesday-2026');
  mkdirSync(outDir, { recursive: true });

  for (const variantId of [undefined, SHAPE]) {
    for (const i of reviewCampaign({ campaign: CAMPAIGN, variantId }).issues) {
      console.error(`${i.severity === 'must' ? 'FIX  ' : 'CHECK'} ${i.where}: ${i.problem}`);
    }
  }

  const spec = variantSpec(SHAPE)!;
  const input = {
    body: BODY, buttonLabel: CAMPAIGN.buttonLabel, buttonUrl: CAMPAIGN.link,
    showButton: spec.showButton, closingNote: CAMPAIGN.closingNote, signature: spec.signature,
  };
  writeFileSync(join(outDir, 'community-friend-corrected.html'), campaignHtml(input));
  writeFileSync(join(outDir, 'community-friend-corrected.txt'), campaignText(input));

  console.log(`\nSubject : ${CAMPAIGN.variants[SHAPE]!.subject}`);
  console.log(`Preview : ${CAMPAIGN.variants[SHAPE]!.previewText}`);
  console.log(`Words   : ${BODY.trim().split(/\s+/).filter(Boolean).length} (the correction adds ~35 over the 80-120 range — expected)`);
  console.log(`\nWritten to ${outDir}: community-friend-corrected.html, .txt`);
}

main();
