/**
 * The printable social media one-pager.
 *
 * Generated from src/lib/socialStandards.ts — the same data the cheat sheet
 * page and the caption linter read. Nothing here is retyped, which is the only
 * reason a PDF is safe to hand out at all: brand guide v1.0 went wrong in six
 * ways in eleven months because a printed reference cannot tell its reader it
 * has gone stale.
 *
 * This sheet therefore carries two things a reference document usually lacks:
 * the date it was generated, and a pointer back to the live page. It is a
 * snapshot, and it says so on its face.
 *
 * Deliberately NOT on the sheet:
 *
 *  - the caption linter. It needs a text box and a machine. Printing its ten
 *    checks would invite someone to run them by eye, which is exactly how the
 *    stale #GivingTuesday and the dead f.mtr.cool link got through.
 *  - the facts bank. Facts carry sources and verification dates and go out of
 *    date fastest; on paper they lose the one thing that makes them usable.
 *
 * What is left is the part that is stable and that somebody needs at the
 * moment of writing a caption: where links go, which tags, how many per
 * platform, which words, and the seven checks only a person can make.
 *
 *   npm run one-pager
 */
import { createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import PDFDocument from 'pdfkit';
import {
  publishedLinks, LINK_RULES, HASHTAG_GROUPS, HASHTAGS, PLATFORMS, activeHashtags,
  settledTerminology, checklistFor, BIO_LINK_URL, SITE_ORIGIN,
} from '../src/lib/socialStandards.ts';

// ─── Brand ────────────────────────────────────────────────────────────────
const GREEN = '#1D5F55';
const GOLD = '#CAA230';
const RUST = '#C77547';
const INK = '#2C3531';
const GRAY = '#6B6B5D';
const LINE = '#D8D5CB';

// ─── Geometry ─────────────────────────────────────────────────────────────
// Letter, half-inch margins. Two columns with a 30pt gutter:
// 36 + 255 + 30 + 255 + 36 = 612.
const M = 36;
const COL_W = 255;
const LEFT = M;
const RIGHT = M + COL_W + 30;
const BOTTOM = 792 - M;

const doc = new PDFDocument({ size: 'LETTER', margin: M, bufferPages: true });
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'brand-and-social', 'jc-social-one-pager.pdf');
doc.pipe(createWriteStream(OUT));

/** Text, measured before it is drawn so the caller always knows where it ended. */
function text(
  s: string,
  x: number,
  y: number,
  w: number,
  o: { size?: number; font?: string; color?: string; gap?: number; indent?: number } = {}
): number {
  const size = o.size ?? 8;
  doc.font(o.font ?? 'Helvetica').fontSize(size).fillColor(o.color ?? INK);
  const h = doc.heightOfString(s, { width: w - (o.indent ?? 0) });
  doc.text(s, x + (o.indent ?? 0), y, { width: w - (o.indent ?? 0) });
  return y + h + (o.gap ?? 0);
}

/** A section heading: gold rule, then the label in spaced small caps. */
function head(label: string, x: number, y: number, w: number): number {
  doc.save().lineWidth(1.4).strokeColor(GOLD)
    .moveTo(x, y).lineTo(x + 26, y).stroke().restore();
  doc.font('Helvetica-Bold').fontSize(9.4).fillColor(GREEN)
    .text(label.toUpperCase(), x, y + 6, { width: w, characterSpacing: 1.1 });
  return y + 6 + doc.heightOfString(label.toUpperCase(), { width: w }) + 5;
}

function hairline(x: number, y: number, w: number): number {
  doc.save().lineWidth(0.5).strokeColor(LINE)
    .moveTo(x, y).lineTo(x + w, y).stroke().restore();
  return y + 6;
}

/** An empty square to tick, and its label beside it. */
function checkbox(label: string, x: number, y: number, w: number): number {
  const box = 8.5;
  doc.save().lineWidth(0.7).strokeColor(GRAY)
    .rect(x, y + 1.5, box, box).stroke().restore();
  return text(label, x + box + 6, y, w - box - 6, { size: 8.4, gap: 5 });
}

// ─── Masthead ─────────────────────────────────────────────────────────────
let y = M;

doc.font('Helvetica-Bold').fontSize(17).fillColor(GREEN)
  .text('SOCIAL MEDIA', LEFT, y, { characterSpacing: 0.6 });
doc.font('Helvetica').fontSize(9.5).fillColor(GRAY)
  .text('The Joseph Center  ·  what to check before a post goes out', LEFT, y + 21);

// The snapshot disclaimer, right-aligned against the title.
const stamp = new Date().toISOString().slice(0, 10);
doc.font('Helvetica').fontSize(7.6).fillColor(GRAY).text(
  `Generated ${stamp}. This is a snapshot — the live version, with the\n` +
  'caption checker, is at dashboard.josephcentergj.com/social',
  LEFT + COL_W + 30, y + 2,
  { width: COL_W, align: 'right' }
);

y = hairline(LEFT, y + 38, COL_W * 2 + 30) + 4;
const TOP = y;

// ─── Left column ──────────────────────────────────────────────────────────
let L = TOP;

L = head('Links', LEFT, L, COL_W);
L = text(
  `Every link is on ${SITE_ORIGIN.replace('https://', '')} — shown here as paths. ` +
  `Instagram's bio points at ${BIO_LINK_URL.replace('https://', '')} permanently; ` +
  'adding a destination below puts it on that page, so the profile never needs editing.',
  LEFT, L, COL_W, { size: 8, color: GRAY, gap: 7 }
);

for (const g of publishedLinks()) {
  doc.font('Helvetica-Bold').fontSize(8.1).fillColor(INK)
    .text(g.label.toUpperCase(), LEFT, L, { width: COL_W, characterSpacing: 0.5 });
  L += doc.heightOfString(g.label.toUpperCase(), { width: COL_W }) + 2.5;

  for (const l of g.links) {
    doc.font('Helvetica').fontSize(8.6).fillColor(INK).text(l.label, LEFT + 6, L, { width: 104 });
    const path = l.url.replace(SITE_ORIGIN, '');
    doc.font('Helvetica').fontSize(7.7).fillColor(GREEN)
      .text(path, LEFT + 108, L + 0.4, { width: COL_W - 108, align: 'right' });
    L += Math.max(
      doc.font('Helvetica').fontSize(8.6).heightOfString(l.label, { width: 104 }),
      doc.fontSize(7.7).heightOfString(path, { width: COL_W - 108 })
    ) + 2.2;
  }
  L += 3.5;
}

L = hairline(LEFT, L + 1, COL_W);
for (const r of LINK_RULES) {
  doc.circle(LEFT + 2, L + 3.4, 1.2).fillColor(GOLD).fill();
  L = text(r, LEFT + 7, L, COL_W - 7, { size: 8, gap: 3.5 });
}

L = head('How many tags', LEFT, L + 9, COL_W);
for (const p of PLATFORMS) {
  const count = p.hashtags.preferred
    ? `${p.hashtags.min}–${p.hashtags.max} (prefer ${p.hashtags.preferred})`
    : `${p.hashtags.min}–${p.hashtags.max}`;
  const links =
    p.linkStyle === 'direct-url' ? 'URL in the post'
      : p.linkStyle === 'link-in-bio' ? 'Link in bio'
        : 'No links';
  doc.font('Helvetica-Bold').fontSize(8.4).fillColor(INK).text(p.name, LEFT, L, { width: 62 });
  doc.font('Helvetica').fontSize(8.4).fillColor(INK).text(count, LEFT + 64, L, { width: 100 });
  doc.font('Helvetica').fontSize(8).fillColor(GRAY)
    .text(links, LEFT + 166, L + 0.3, { width: COL_W - 166, align: 'right' });
  L += 11;
}

L = head('Before you post', LEFT, L + 3, COL_W);
L = text(
  'The checks a machine cannot make. The caption checker on /social covers the rest.',
  LEFT, L, COL_W, { size: 7.6, color: GRAY, gap: 5 }
);
for (const c of checklistFor('human')) {
  L = checkbox(c.text, LEFT, L, COL_W);
}

// ─── Right column ─────────────────────────────────────────────────────────
let R = TOP;

R = head('Hashtags', RIGHT, R, COL_W);
for (const g of HASHTAG_GROUPS) {
  const tags = HASHTAGS.filter((h) => h.group === g.id && !h.dateBound);
  if (tags.length === 0) continue;
  doc.font('Helvetica-Bold').fontSize(8.1).fillColor(INK)
    .text(g.label.toUpperCase(), RIGHT, R, { width: COL_W, characterSpacing: 0.5 });
  R += doc.heightOfString(g.label.toUpperCase(), { width: COL_W }) + 2;
  R = text(tags.map((t) => `#${t.tag}`).join('  '), RIGHT, R, COL_W,
    { size: 8.8, font: 'Helvetica-Bold', color: GREEN, gap: 1.5 });
  R = text(g.guidance, RIGHT, R, COL_W, { size: 7.6, color: GRAY, gap: 5.5 });
}

// `activeHashtags()`, not `HASHTAGS` — a printed sheet must never advertise a
// tag that has already expired. The first render of this page did exactly
// that: it listed #GivingTuesday two weeks after Giving Tuesday, which is the
// same failure as the stale #GivingTuesday found on a live 12/17 post. If
// nothing is live on the day it is generated, the line is simply absent.
const dated = activeHashtags().filter((h) => h.dateBound);
if (dated.length > 0) {
  R = text(
    'Date-bound, and only on the day itself: ' +
    dated.map((h) => `#${h.tag} (through ${h.validUntil})`).join(', ') + '.',
    RIGHT, R, COL_W, { size: 7.6, color: RUST, gap: 7 }
  );
}

const signOff = PLATFORMS.find((p) => p.signOff)?.signOff;
if (signOff) {
  R = head('LinkedIn sign-off', RIGHT, R, COL_W);
  R = text('Every LinkedIn post ends with these two lines.', RIGHT, R, COL_W,
    { size: 7.6, color: GRAY, gap: 3 });
  for (const line of signOff) {
    R = text(line, RIGHT, R, COL_W, { size: 8.6, font: 'Helvetica-Bold', gap: 1.5 });
  }
  R += 6;
}

R = head('Words', RIGHT, R, COL_W);
for (const t of settledTerminology()) {
  if (t.avoid.length > 0) {
    doc.font('Helvetica-Bold').fontSize(7.2).fillColor(RUST).text('NO', RIGHT, R + 0.6, { width: 16 });
    R = text(t.avoid.join('  ·  '), RIGHT + 18, R, COL_W - 18, { size: 8, color: GRAY, gap: 1.2 });
  }
  doc.font('Helvetica-Bold').fontSize(7.2).fillColor(GREEN).text('YES', RIGHT, R + 0.6, { width: 16 });
  R = text(t.use, RIGHT + 18, R, COL_W - 18, { size: 8, font: 'Helvetica-Bold', gap: 4.5 });
}

// ─── Notes ───────────────────────────────────────────────────────────────
// Whatever space is left goes under the shorter column as ruled writing room.
// Unlabelled white space on a reference sheet reads as a mistake; ruled space
// reads as an invitation, and this sheet is meant to be written on.
const notesX = L <= R ? LEFT : RIGHT;
const foot = Math.min(L, R) + 14;
if (BOTTOM - foot > 46) {
  doc.save().lineWidth(1.4).strokeColor(GOLD)
    .moveTo(notesX, foot).lineTo(notesX + 26, foot).stroke().restore();
  doc.font('Helvetica-Bold').fontSize(9.4).fillColor(GREEN)
    .text('NOTES', notesX, foot + 6, { width: COL_W, characterSpacing: 1.1 });
  let n = foot + 28;
  while (n < BOTTOM - 4) {
    doc.save().lineWidth(0.4).strokeColor(LINE)
      .moveTo(notesX, n).lineTo(notesX + COL_W, n).stroke().restore();
    n += 17;
  }
}

// ─── One page, as a checked property rather than a hope ───────────────────
const pages = doc.bufferedPageRange().count;
const overflow = Math.max(L, R) - BOTTOM;
doc.flushPages();
doc.end();

if (pages !== 1) {
  throw new Error(
    `The one-pager rendered ${pages} pages. Something was added to the standards ` +
    'that no longer fits; cut or condense rather than letting it spill.'
  );
}
console.log(`one-pager: 1 page, ${Math.round(BOTTOM - Math.max(L, R))}pt of slack left`);
if (overflow > -12) console.warn('  warning: under 12pt of slack — nearly full');
console.log(`  left column ends at ${Math.round(L)}, right at ${Math.round(R)}, floor ${BOTTOM}`);
console.log(`  wrote ${OUT}`);
