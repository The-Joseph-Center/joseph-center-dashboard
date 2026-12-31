/**
 * Render social cards: JSON source → PNG, one file per output.
 *
 *   pnpm social:render social-cards/2027/01-jan/2027-01-06_wed_plates-served.json
 *   pnpm social:render --month 2027-01
 *   pnpm social:render --all
 *   options: --csv <path>   write image-mix rows somewhere other than social-cards/image-mix.csv
 *
 * Spec: docs/social-image-system-code-handoff.md. The rules (names, the
 * verification gate, copy checks, mix rows) are pure modules in src/lib with
 * tests; this file only draws, measures and writes.
 *
 * Drawing is headless Chrome or Edge, driven over the DevTools protocol with
 * Node's built-in WebSocket, so there is nothing to install and nothing is
 * downloaded. Set CHROME_PATH to use a particular browser. No network is used:
 * fonts and the logo are inlined into the page as data URLs.
 *
 * Exits non-zero on any failure: a rule broken, a font not loaded, text that
 * still overflows at its minimum size, a contrast or margin breach.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BRAND_COLORS, BRAND_FONTS, MIN_TEXT_PX, contrastFloor, contrastRatio } from '../../src/lib/socialStandards.ts';
import { RATIO_SIZE, cardFileName, monthFolder, nextVersion, postFolder, sourceBaseName, type CardRatio } from '../../src/lib/cardNaming.ts';
import { expandCard, mixRowsFor, type CardFile, type RenderJob } from '../../src/lib/cardSpec.ts';
import { formatMixCsv, parseMixCsv, upsertCardRows, MIX_COLUMNS } from '../../src/lib/cardMix.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../social-cards');
const ASSETS = join(ROOT, '_assets');
const TEMPLATES = join(ROOT, '_templates');
const LOGO = join(ASSETS, 'logos', 'jc-badge-cream.png');

/** Per-ratio sizes, from the handoff §5. Text sizes are starting points: data-fit may shrink them. */
type Sizes = { mx: number; my: number; logo: number; prefix: number; figure: number; label: number; tagline: number; url: number; headline: number; action: number };
const SIZES: Record<CardRatio, Sizes> = {
  '4x5': { mx: 90, my: 120, logo: 140, prefix: 44, figure: 360, label: 56, tagline: 40, url: 32, headline: 88, action: 64 },
  '1x1': { mx: 80, my: 80, logo: 110, prefix: 40, figure: 300, label: 50, tagline: 36, url: 32, headline: 76, action: 58 },
  '16x9': { mx: 120, my: 90, logo: 120, prefix: 40, figure: 300, label: 50, tagline: 36, url: 32, headline: 80, action: 58 },
  // LinkedIn landscape, 1200×627. Short, so text starts smaller; nothing goes under the 32 px floor, and gold text stays at 48 px for contrast.
  '191x100': { mx: 72, my: 44, logo: 80, prefix: 32, figure: 170, label: 36, tagline: 32, url: 32, headline: 60, action: 48 },
};

/** Instagram's profile grid shows 4x5 posts cropped to 3:4: 34 px off each side. */
const IG_GRID_TRIM: Partial<Record<CardRatio, number>> = { '4x5': 34 };

// ─── Arguments ───────────────────────────────────────────────────────────

function cardFiles(args: string[]): { files: string[]; csv: string } {
  let csv = join(ROOT, 'image-mix.csv');
  const files: string[] = [];
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      if (n.startsWith('_') || n.startsWith('.') || n === 'export') return [];
      return statSync(p).isDirectory() ? walk(p) : n.endsWith('.json') ? [p] : [];
    });
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--csv') csv = resolve(args[++i] ?? '');
    else if (a === '--all') files.push(...walk(ROOT));
    else if (a === '--month') {
      const m = args[++i] ?? '';
      if (!/^\d{4}-\d{2}$/.test(m)) throw new Error('--month needs YYYY-MM, e.g. --month 2027-01');
      const dir = join(ROOT, monthFolder(`${m}-01`));
      if (!existsSync(dir)) throw new Error(`No folder ${relative(process.cwd(), dir)}.`);
      files.push(...walk(dir));
    } else files.push(resolve(a));
  }
  if (!files.length) throw new Error('Nothing to render. Give a card JSON, --month YYYY-MM or --all.');
  return { files: [...new Set(files)].sort(), csv };
}

// ─── Browser ─────────────────────────────────────────────────────────────

const BROWSERS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean) as string[];

class Browser {
  private proc!: ChildProcess;
  private ws!: WebSocket;
  private id = 0;
  private pending = new Map<number, (m: { result?: any; error?: { message: string } }) => void>();
  private waiters = new Map<string, () => void>();
  private profile = mkdtempSync(join(tmpdir(), 'jc-cards-'));

  async start() {
    const bin = BROWSERS.find((b) => existsSync(b));
    if (!bin) throw new Error('No Chrome or Edge found. Install one, or set CHROME_PATH.');
    this.proc = spawn(bin, [
      '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${this.profile}`,
      '--force-color-profile=srgb', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking', 'about:blank',
    ], { stdio: 'ignore' });
    const portFile = join(this.profile, 'DevToolsActivePort');
    let port = '';
    for (let i = 0; i < 80 && !port; i++) {
      await sleep(125);
      if (existsSync(portFile)) port = readFileSync(portFile, 'utf8').split('\n')[0] ?? '';
    }
    if (!port) throw new Error(`${basename(bin)} did not start.`);
    const targets: { type: string; webSocketDebuggerUrl: string }[] = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('No browser page to draw in.');
    this.ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, fail) => { this.ws.addEventListener('open', ok); this.ws.addEventListener('error', fail); });
    this.ws.addEventListener('message', (e) => {
      const m = JSON.parse(String(e.data));
      if (m.id) { this.pending.get(m.id)?.(m); this.pending.delete(m.id); }
      else if (m.method) { this.waiters.get(m.method)?.(); this.waiters.delete(m.method); }
    });
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }

  send(method: string, params: object = {}): Promise<any> {
    return new Promise((ok, fail) => {
      const id = ++this.id;
      this.pending.set(id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : ok(m.result)));
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Resolves on the next occurrence of a protocol event. Register before triggering it. */
  next(method: string, timeoutMs = 15000): Promise<void> {
    return new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error(`Timed out waiting for ${method}.`)), timeoutMs);
      this.waiters.set(method, () => { clearTimeout(t); ok(); });
    });
  }

  async stop() {
    try { this.ws?.close(); } catch { /* already closed */ }
    this.proc?.kill();
    await sleep(200);
    rmSync(this.profile, { recursive: true, force: true });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ─── Page ────────────────────────────────────────────────────────────────

const dataUrl = (file: string, type: string) => `data:${type};base64,${readFileSync(file).toString('base64')}`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

let fontCss = '';
function fonts(): string {
  if (!fontCss) {
    fontCss = Object.values(BRAND_FONTS).map((f) =>
      `@font-face { font-family: "${f.family}"; src: url("${dataUrl(join(ASSETS, 'fonts', f.file), 'font/ttf')}") format("truetype"); font-weight: 100 900; font-style: normal; }`,
    ).join('\n');
  }
  return fontCss;
}

/** Phone numbers and other hyphenated digit runs never break across lines ("1-" / "888-373-7888"). */
function keepNumbersWhole(html: string): string {
  return html.replace(/\d[\d-]{5,}\d/g, (m) => (m.includes('-') ? `<span style="white-space:nowrap">${m}</span>` : m));
}
function pageHtml(job: RenderJob): string {
  const { width, height } = RATIO_SIZE[job.ratio];
  const s = SIZES[job.ratio];
  const vars = [
    `--w:${width}px`, `--h:${height}px`,
    ...Object.entries(s).map(([k, v]) => `--${k}:${v}px`),
    `--bg:${BRAND_COLORS.deep_green}`, `--cream:${BRAND_COLORS.cream}`, `--gold:${BRAND_COLORS.gold}`,
    `--font-heading:"${BRAND_FONTS.heading.family}"`, `--font-body:"${BRAND_FONTS.body.family}"`,
  ].join(';');
  let body = readFileSync(join(TEMPLATES, job.template, 'template.html'), 'utf8');
  const values: Record<string, string> = { ...job.data };
  const logo = dataUrl(LOGO, 'image/png');
  // A newline in the JSON forces a line break, e.g. between two sentences.
  body = body.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (k === 'logo' ? logo : keepNumbersWhole(esc(values[k] ?? '')).replace(/\n/g, '<br>')));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${fonts()}\n:root{${vars}}\n${readFileSync(join(TEMPLATES, 'base.css'), 'utf8')}</style></head><body>${body}</body></html>`;
}

/**
 * Runs inside the page: drop empty optional elements, confirm the fonts and
 * logo loaded, shrink each data-fit element until it fits its line budget and
 * its box, then report every element's final size, colour and position.
 */
const MEASURE = `(async () => {
  const data = ${'__DATA__'};
  for (const el of document.querySelectorAll('[data-if]')) if (!(data[el.dataset.if] || '').trim()) el.remove();
  await document.fonts.ready;
  const fonts = [...document.fonts].map((f) => ({ family: f.family.replace(/"/g, ''), status: f.status }));
  const img = document.querySelector('.footer img');
  if (img && !img.complete) await new Promise((r) => { img.onload = r; img.onerror = r; });
  const problems = [];
  const lines = (el) => {
    const r = document.createRange(); r.selectNodeContents(el);
    const tops = new Set([...r.getClientRects()].map((x) => Math.round(x.top)));
    return tops.size;
  };
  for (const el of document.querySelectorAll('[data-fit]')) {
    const max = Number(el.dataset.lines), min = Number(el.dataset.min);
    let px = parseFloat(getComputedStyle(el).fontSize);
    const bad = () => lines(el) > max || el.scrollWidth > el.clientWidth + 1;
    while (bad() && px > min) { px -= 2; el.style.fontSize = px + 'px'; }
    if (bad()) problems.push(el.className + ': "' + el.textContent.trim() + '" does not fit in ' + max + ' line(s) even at ' + px + 'px.');
  }
  const stack = document.querySelector('.stack');
  if (stack.scrollHeight > stack.clientHeight + 1) problems.push('The text stack is ' + (stack.scrollHeight - stack.clientHeight) + 'px taller than the space above the footer.');
  const box = (el) => { const r = el.getBoundingClientRect(); return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; };
  const ink = (el) => { const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect(); return { x0: b.left, y0: b.top, x1: b.right, y1: b.bottom }; };
  const items = [...document.querySelectorAll('[data-fit]')].map((el) => ({
    name: el.className, text: el.textContent.trim(), px: parseFloat(getComputedStyle(el).fontSize),
    color: getComputedStyle(el).color, box: ink(el),
  }));
  const logo = img ? { box: box(img), natural: img.naturalWidth, shown: img.getBoundingClientRect().width } : null;
  return { fonts, problems, items, logo, bg: getComputedStyle(document.body).backgroundColor };
})()`;

const rgbToHex = (rgb: string) => '#' + (rgb.match(/\d+/g) ?? []).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase();

async function draw(browser: Browser, job: RenderJob, dir: string): Promise<{ png: Buffer; problems: string[] }> {
  const { width, height } = RATIO_SIZE[job.ratio];
  const file = join(dir, `${job.stem}.html`);
  writeFileSync(file, pageHtml(job));
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const loaded = browser.next('Page.loadEventFired');
  await browser.send('Page.navigate', { url: pathToFileURL(file).href });
  await loaded;
  const r = await browser.send('Runtime.evaluate', { expression: MEASURE.replace('__DATA__', JSON.stringify(job.data)), awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`Page script failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
  const m = r.result.value as {
    fonts: { family: string; status: string }[]; problems: string[]; bg: string;
    items: { name: string; text: string; px: number; color: string; box: { x0: number; y0: number; x1: number; y1: number } }[];
    logo: { box: { x0: number; y0: number; x1: number; y1: number }; natural: number; shown: number } | null;
  };
  const problems = [...m.problems];

  for (const f of Object.values(BRAND_FONTS)) {
    if (!m.fonts.some((x) => x.family === f.family && x.status === 'loaded')) problems.push(`Font ${f.family} did not load; refusing to render with a fallback.`);
  }
  const bg = rgbToHex(m.bg);
  const s = SIZES[job.ratio];
  const trim = IG_GRID_TRIM[job.ratio] ?? 0;
  for (const it of m.items) {
    if (it.px < MIN_TEXT_PX) problems.push(`${it.name} is ${it.px}px; the minimum is ${MIN_TEXT_PX}px.`);
    const ratio = contrastRatio(rgbToHex(it.color), bg);
    if (ratio < contrastFloor(it.px)) problems.push(`${it.name} at ${it.px}px is ${ratio.toFixed(2)}:1 on the background; it needs ${contrastFloor(it.px)}:1.`);
  }
  const boxes = [...m.items.map((i) => ({ name: i.name, ...i.box })), ...(m.logo ? [{ name: 'logo', ...m.logo.box }] : [])];
  for (const b of boxes) {
    if (b.x0 < s.mx - 1 || b.x1 > width - s.mx + 1 || b.y0 < s.my - 1 || b.y1 > height - s.my + 1) {
      problems.push(`${b.name} reaches into the ${s.mx}×${s.my}px margin (box ${[b.x0, b.y0, b.x1, b.y1].map(Math.round).join(', ')} in ${width}×${height}).`);
    }
    if (trim && (b.x0 < trim || b.x1 > width - trim)) problems.push(`${b.name} falls inside the ${trim}px Instagram grid crop.`);
  }
  if (m.logo && m.logo.natural < m.logo.shown) problems.push(`The logo is upscaled (${m.logo.natural}px shown at ${m.logo.shown}px).`);

  const shot = await browser.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 }, captureBeyondViewport: false });
  return { png: Buffer.from(shot.data, 'base64'), problems };
}

// ─── Main ────────────────────────────────────────────────────────────────

async function main() {
  const { files, csv } = cardFiles(process.argv.slice(2));
  const browser = new Browser();
  const scratch = mkdtempSync(join(tmpdir(), 'jc-card-pages-'));
  let failed = false;
  let mixRows = existsSync(csv) ? parseMixCsv(readFileSync(csv, 'utf8')) : [];
  const mixWarnings: string[] = [];

  try {
    await browser.start();
    for (const file of files) {
      const rel = relative(process.cwd(), file);
      const card = JSON.parse(readFileSync(file, 'utf8')) as CardFile;
      const name = basename(file, '.json');
      const slug = name.split('_').slice(2).join('_');
      const problems: string[] = [];
      try {
        if (sourceBaseName(card.post_date, slug) !== name) problems.push(`File name should be ${sourceBaseName(card.post_date, slug)}.json for post_date ${card.post_date}.`);
      } catch (e) {
        problems.push((e as Error).message);
      }
      const { jobs, errors, warnings } = problems.length ? { jobs: [], errors: problems, warnings: [] } : expandCard(card, slug);
      console.log(`\n${rel}`);
      if (errors.length) {
        failed = true;
        for (const e of errors) console.log(`  ✗ ${e}`);
        continue;
      }

      // Draw everything first; write nothing unless every file passes.
      const drawn: { job: RenderJob; png: Buffer }[] = [];
      let cardFailed = false;
      for (const job of jobs) {
        const { png, problems: p } = await draw(browser, job, scratch);
        if (p.length) {
          cardFailed = true;
          for (const e of p) console.log(`  ✗ ${job.stem}: ${e}`);
        }
        drawn.push({ job, png });
      }
      if (cardFailed) {
        failed = true;
        continue;
      }

      // One folder per post, so 01-06 and 01-16 can't be mixed up in a flat list.
      const exportDir = join(dirname(file), 'export', postFolder(card.post_date, slug));
      const oldDir = join(exportDir, '_old');
      mkdirSync(oldDir, { recursive: true });
      const existing = [...readdirSync(exportDir), ...readdirSync(oldDir)];
      for (const { job, png } of drawn) {
        // An identical image keeps its current file and version.
        const current = readdirSync(exportDir).find((n) => n.startsWith(`${job.stem}_v`) && n.endsWith('.png'));
        if (current && readFileSync(join(exportDir, current)).equals(png)) {
          console.log(`  = ${current}  unchanged  (${job.use})`);
          continue;
        }
        const version = nextVersion(job.stem, existing);
        for (const n of readdirSync(exportDir)) {
          if (n.startsWith(`${job.stem}_v`) && n.endsWith('.png')) renameSync(join(exportDir, n), join(oldDir, n));
        }
        const out = cardFileName({ postDate: job.postDate, slug: job.slug, platform: job.platform, ratio: job.ratio, slide: job.slide, version, unverified: job.unverified });
        writeFileSync(join(exportDir, out), png);
        const { width, height } = RATIO_SIZE[job.ratio];
        console.log(`  ✓ ${out}  ${width}×${height}  ${(png.length / 1024).toFixed(0)} KB  ${job.unverified ? 'UNVERIFIED' : 'ok'}  (${job.use})`);
      }
      for (const w of warnings) console.log(`  ! ${w}`);
      console.log(`  alt text: ${card.alt_text}`);

      const up = upsertCardRows(mixRows, mixRowsFor(card, slug));
      mixRows = up.rows;
      mixWarnings.push(...up.warnings);
    }
  } finally {
    await browser.stop();
    rmSync(scratch, { recursive: true, force: true });
  }

  if (mixRows.length || existsSync(csv)) {
    writeFileSync(csv, mixRows.length ? formatMixCsv(mixRows) : MIX_COLUMNS.join(',') + '\n');
    console.log(`\nimage-mix rows updated in ${relative(process.cwd(), csv)}`);
    for (const w of mixWarnings) console.log(`  ! ${w}`);
  }
  if (failed) {
    console.log('\nFailed: nothing was written for the cards marked ✗.');
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(`\n✗ ${(e as Error).message}`);
  process.exit(1);
});
