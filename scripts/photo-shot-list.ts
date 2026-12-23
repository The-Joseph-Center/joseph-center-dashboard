/**
 * The shot list for volunteer photographers, as a printable PDF.
 *
 * Generated from src/lib/photoLibrary.ts — the same list that names the
 * library folders in the shared drive — so what a photographer is asked for
 * and where it is filed cannot disagree.
 *
 * Written for volunteers, not staff: no hashtags, no tools, nothing internal.
 * The rules come first and in a box, because they are the part that protects
 * the people in the photos.
 *
 *   npm run shot-list
 */
import { createWriteStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import PDFDocument from 'pdfkit';
import { SHOT_CATEGORIES, PHOTO_RULES, PHOTO_SPECS, totals } from '../src/lib/photoLibrary.ts';

const GREEN = '#1D5F55';
const GOLD = '#CAA230';
const RUST = '#C77547';
const INK = '#2C3531';
const GRAY = '#6B6B5D';
const LINE = '#D8D5CB';
const CREAM = '#F5F1E8';

// Letter, half-inch margins, two 255pt columns with a 30pt gutter.
const M = 36;
const W = 612 - M * 2;
const COL_W = 255;
const LEFT = M;
const RIGHT = M + COL_W + 30;
const BOTTOM = 792 - M - 14; // room for the footer

const doc = new PDFDocument({ size: 'LETTER', margin: M, bufferPages: true });
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'brand-and-social', 'jc-photo-shot-list.pdf');
doc.pipe(createWriteStream(OUT));

function text(
  s: string, x: number, y: number, w: number,
  o: { size?: number; font?: string; color?: string; gap?: number; lineGap?: number } = {}
): number {
  doc.font(o.font ?? 'Helvetica').fontSize(o.size ?? 9.5).fillColor(o.color ?? INK);
  const opts = { width: w, lineGap: o.lineGap ?? 1.5 };
  const h = doc.heightOfString(s, opts);
  doc.text(s, x, y, opts);
  return y + h + (o.gap ?? 0);
}

function head(label: string, x: number, y: number, w: number): number {
  doc.save().lineWidth(1.4).strokeColor(GOLD).moveTo(x, y).lineTo(x + 26, y).stroke().restore();
  doc.font('Helvetica-Bold').fontSize(10).fillColor(GREEN)
    .text(label.toUpperCase(), x, y + 6, { width: w, characterSpacing: 1.1 });
  return y + 6 + doc.heightOfString(label.toUpperCase(), { width: w }) + 6;
}

function checkbox(label: string, x: number, y: number, w: number): number {
  const box = 8.5;
  doc.save().lineWidth(0.7).strokeColor(GRAY).rect(x, y + 1.5, box, box).stroke().restore();
  return text(label, x + box + 7, y, w - box - 7, { size: 9.2, gap: 4.5 });
}

function masthead(title: string, sub: string): number {
  doc.font('Helvetica-Bold').fontSize(18).fillColor(GREEN).text(title, LEFT, M, { characterSpacing: 0.6 });
  doc.font('Helvetica').fontSize(10).fillColor(GRAY).text(sub, LEFT, M + 23);
  doc.save().lineWidth(0.5).strokeColor(LINE).moveTo(LEFT, M + 42).lineTo(LEFT + W, M + 42).stroke().restore();
  return M + 56;
}

// ─── Page 1: why, the rules, how to shoot ─────────────────────────────────

const t = totals();
let y = masthead('PHOTO SHOT LIST', 'The Joseph Center  ·  for volunteer photographers');

y = text(
  'Thank you for lending your eye. We share what happens at The Joseph Center four times a week, and ' +
  'a real photo does more for a post than anything we can write. This list is what we need on hand so ' +
  'that every post, all year, has something true to show.',
  LEFT, y, W, { size: 10.5, gap: 12, lineGap: 2 }
);

// The rules, boxed, before anything else.
const rulesTop = y;
let ry = rulesTop + 12;
doc.font('Helvetica-Bold').fontSize(10).fillColor(RUST)
  .text('FIRST, THE RULES', LEFT + 14, ry, { characterSpacing: 1.1 });
ry += 18;
PHOTO_RULES.forEach((r, i) => {
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(RUST).text(`${i + 1}`, LEFT + 14, ry);
  ry = text(r, LEFT + 30, ry, W - 44, { size: 9.5, gap: 5 });
});
const rulesBottom = ry + 7;
doc.save().lineWidth(1).strokeColor(RUST).rect(LEFT, rulesTop, W, rulesBottom - rulesTop).stroke().restore();
y = rulesBottom + 20;

// How to shoot (left) and what we're aiming for (right).
let ly = head('How to shoot', LEFT, y, COL_W);
for (const s of PHOTO_SPECS) {
  doc.font('Helvetica-Bold').fontSize(9.3).fillColor(INK).text(s.label, LEFT, ly);
  ly = text(s.text, LEFT, ly + 12, COL_W, { size: 9.3, gap: 7 });
}

let ry2 = head("What we're aiming for", RIGHT, y, COL_W);
ry2 = text(
  `About ${t.photos} photos and ${t.clips} short videos across the year — enough to go months without ` +
  'repeating one. Any amount helps; one good afternoon is a great start.',
  RIGHT, ry2, COL_W, { size: 9.3, gap: 8 }
);
doc.font('Helvetica-Bold').fontSize(8.2).fillColor(GRAY);
doc.text('PROGRAM', RIGHT, ry2, { width: 150, characterSpacing: 0.6 });
doc.text('PHOTOS', RIGHT + 160, ry2, { width: 45, align: 'right', characterSpacing: 0.6 });
doc.text('VIDEOS', RIGHT + 210, ry2, { width: 45, align: 'right', characterSpacing: 0.6 });
ry2 += 14;
for (const c of SHOT_CATEGORIES) {
  doc.save().lineWidth(0.5).strokeColor(LINE).moveTo(RIGHT, ry2 - 3).lineTo(RIGHT + COL_W, ry2 - 3).stroke().restore();
  doc.font('Helvetica').fontSize(9.3).fillColor(INK).text(c.folder, RIGHT, ry2, { width: 158 });
  doc.text(String(c.photos), RIGHT + 160, ry2, { width: 45, align: 'right' });
  doc.text(String(c.clips), RIGHT + 210, ry2, { width: 45, align: 'right' });
  ry2 += 16;
}
doc.save().lineWidth(0.8).strokeColor(GRAY).moveTo(RIGHT, ry2 - 3).lineTo(RIGHT + COL_W, ry2 - 3).stroke().restore();
doc.font('Helvetica-Bold').fontSize(9.3).fillColor(INK).text('Total', RIGHT, ry2);
doc.text(String(t.photos), RIGHT + 160, ry2, { width: 45, align: 'right' });
doc.text(String(t.clips), RIGHT + 210, ry2, { width: 45, align: 'right' });
ry2 += 16;

y = Math.max(ly, ry2) + 14;
y = head('Sending them to us', LEFT, y, W);
y = text(
  'Your Joseph Center contact will give you a link to upload to. Send the originals at full size, straight ' +
  'from your camera or phone — please don\'t edit, filter or resize them first. Questions about who you can ' +
  'photograph? Ask the staff member on site, or Eric Phifer at ephifer@josephcentergj.com · (970) 245-4672.',
  LEFT, y, W, { size: 9.5, gap: 0 }
);
if (y > BOTTOM) throw new Error(`Page 1 overflows by ${Math.ceil(y - BOTTOM)}pt`);

// ─── Page 2+: the shot list, by program ───────────────────────────────────

doc.addPage();
let top = masthead('THE SHOTS', 'By program  ·  tick them off as you go');

type Category = (typeof SHOT_CATEGORIES)[number];
const TICK_INSET = 15.5;

/** Height of the caution box for a given width. */
function cautionHeight(c: Category, w: number): number {
  if (!c.caution) return 0;
  doc.font('Helvetica').fontSize(8.8);
  return 2 + doc.heightOfString(c.caution, { width: w - 16, lineGap: 1.5 }) + 12 + 10;
}

/**
 * Height of a block whose ticks are laid out in `cols` columns of `colW`.
 * Measured with the same fonts it is drawn in, so a block is never split.
 */
function blockHeight(c: Category, w: number, cols: 1 | 2, colW: number): number {
  doc.font('Helvetica-Bold').fontSize(10);
  let h = 6 + doc.heightOfString(c.folder.toUpperCase(), { width: w }) + 6 + 12;
  doc.font('Helvetica').fontSize(9.2);
  const heights = c.shots.map((s) => doc.heightOfString(s, { width: colW - TICK_INSET, lineGap: 1.5 }) + 4.5);
  if (cols === 1) h += heights.reduce((a, b) => a + b, 0);
  else {
    const half = Math.ceil(heights.length / 2);
    for (let i = 0; i < half; i++) h += Math.max(heights[i]!, heights[i + half] ?? 0);
  }
  return h + cautionHeight(c, w) + 16;
}

function caution(c: Category, x: number, y: number, w: number): number {
  if (!c.caution) return y;
  const top = y + 2;
  doc.font('Helvetica').fontSize(8.8);
  const h = doc.heightOfString(c.caution, { width: w - 16, lineGap: 1.5 }) + 12;
  doc.save().rect(x, top, w, h).fill(CREAM).restore();
  doc.save().rect(x, top, 3, h).fill(RUST).restore();
  text(c.caution, x + 10, top + 6, w - 16, { size: 8.8 });
  return top + h + 10;
}

function drawBlock(c: Category, x: number, y: number, w: number, cols: 1 | 2): number {
  let by = head(c.folder, x, y, w);
  doc.font('Helvetica').fontSize(8.6).fillColor(GRAY)
    .text(`Aim for ${c.photos} photos · ${c.clips} video${c.clips === 1 ? '' : 's'}`, x, by - 2);
  by += 12;
  if (cols === 1) {
    for (const s of c.shots) by = checkbox(s, x, by, w);
  } else {
    // Row by row, so each pair lines up and a long item pushes both down.
    const half = Math.ceil(c.shots.length / 2);
    for (let i = 0; i < half; i++) {
      const a = checkbox(c.shots[i]!, LEFT, by, COL_W);
      const b = c.shots[i + half] ? checkbox(c.shots[i + half]!, RIGHT, by, COL_W) : by;
      by = Math.max(a, b);
    }
  }
  return caution(c, x, by, w) + 16;
}

// Fill the left column, then the right. A block that fits neither goes
// full width under both, its ticks in two columns, before a new page is
// started — otherwise one tall section strands itself on a page of its own.
const ys = { left: top, right: top };
let side: 'left' | 'right' = 'left';
for (const c of SHOT_CATEGORIES) {
  const one = blockHeight(c, COL_W, 1, COL_W);
  if (ys[side] + one > BOTTOM && side === 'left') side = 'right';
  if (ys[side] + one <= BOTTOM) {
    ys[side] = drawBlock(c, side === 'left' ? LEFT : RIGHT, ys[side], COL_W, 1);
    continue;
  }
  const under = Math.max(ys.left, ys.right);
  if (under + blockHeight(c, W, 2, COL_W) > BOTTOM) {
    doc.addPage();
    top = masthead('THE SHOTS', 'continued');
    ys.left = ys.right = top;
    side = 'left';
    ys.left = drawBlock(c, LEFT, top, COL_W, 1);
    continue;
  }
  ys.left = ys.right = drawBlock(c, LEFT, under, W, 2);
}

// ─── Footer on every page ─────────────────────────────────────────────────

const stamp = new Date().toISOString().slice(0, 10);
const range = doc.bufferedPageRange();
for (let i = 0; i < range.count; i++) {
  doc.switchToPage(range.start + i);
  // pdfkit starts a new page when text crosses the bottom margin, and the
  // footer sits on it. Lift the margin while drawing it.
  doc.page.margins.bottom = 0;
  doc.font('Helvetica').fontSize(7.6).fillColor(GRAY).text(
    `The Joseph Center  ·  Photo shot list  ·  updated ${stamp}  ·  page ${i + 1} of ${range.count}`,
    LEFT, 792 - M - 6, { width: W, align: 'center', lineBreak: false }
  );
}

doc.end();
console.log(`Wrote ${OUT} — ${range.count} page${range.count === 1 ? '' : 's'}, ${t.photos} photos / ${t.clips} videos across ${SHOT_CATEGORIES.length} programs.`);
