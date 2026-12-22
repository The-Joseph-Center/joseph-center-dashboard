/**
 * Can a browser upload straight into the shared Google Drive?
 *
 * The post brief form wants staff photos and video to land in the shared
 * drive, because Metricool's planner pulls from Drive directly. Video rules out
 * relaying bytes through a Netlify function (payload cap, ten seconds). The
 * plan is: a function starts a resumable upload session with the Drive
 * credential, hands the browser only the session URL — which can upload that
 * one file and nothing else — and the browser sends the bytes to Google itself.
 *
 * Google documents that pattern for Cloud Storage, where the session must be
 * started with the browser's Origin header. Drive's docs are silent. This
 * settles it with a real browser against the real drive:
 *
 *   A  one PUT of 25 MB, session started WITH the page's Origin
 *   B  one PUT of 2 MB,  session started WITHOUT an Origin    (the control)
 *   C  25 MB in 8 MB chunks, WITH Origin — and whether the browser can read
 *      the Range header on each 308, which is what resuming a dropped phone
 *      upload depends on
 *
 * Then Drive is asked what actually arrived, by name and size — the browser's
 * word for it is not enough.
 *
 * Run:   node --env-file=.env scripts/drive-upload-spike.ts <shared drive or folder link>
 * Needs: GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and
 *        GOOGLE_DRIVE_REFRESH_TOKEN from `node scripts/google-oauth.mjs --drive`.
 *        No credential is ever printed.
 *
 * Leaves one folder, "Post brief upload test …", in the target so you can see
 * the files — and check Metricool can see them too. Delete it when done.
 *
 * Add --safari to repeat the run in Safari afterwards (it opens a window),
 * since staff will mostly upload from iPhones.
 */
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8911;
const ORIGIN = `http://localhost:${PORT}`;
const EDGE = '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge';
const MB = 1024 * 1024;
const CHUNK = 8 * MB; // Drive wants chunks in multiples of 256 KB

// ─── Credentials, by name only ───────────────────────────────────────────

const NEEDED = ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_DRIVE_REFRESH_TOKEN'];
const missing = NEEDED.filter((n) => !process.env[n]);
if (missing.length) {
  console.error(`Missing: ${missing.join(', ')}`);
  if (missing.includes('GOOGLE_DRIVE_REFRESH_TOKEN')) {
    console.error('Grant Drive access first:  node scripts/google-oauth.mjs --drive');
  }
  process.exit(1);
}

const link = process.argv.slice(2).find((a) => !a.startsWith('--'));
const target = link ? (/folders\/([\w-]+)/.exec(link)?.[1] ?? (/^[\w-]{10,}$/.test(link) ? link : null)) : null;
if (!target) {
  console.error('Give the shared drive (or a folder in it) as a link or id:');
  console.error('  node --env-file=.env scripts/drive-upload-spike.ts https://drive.google.com/drive/folders/…');
  process.exit(1);
}

async function accessToken(): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
      refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN!,
    }),
  });
  const data = (await res.json()) as { access_token?: string; scope?: string; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    console.error(`Token refresh failed: ${data.error ?? res.status} ${data.error_description ?? ''}`);
    process.exit(1);
  }
  console.log(`Token ok. Granted scope: ${data.scope}`);
  return data.access_token;
}

const token = await accessToken();
const auth = { Authorization: `Bearer ${token}` };
const DRIVE = 'https://www.googleapis.com/drive/v3';

/** Drive's error, reduced to what is worth reading. Messages carry no secrets. */
async function why(res: Response): Promise<string> {
  const body = await res.text();
  try {
    const e = JSON.parse(body).error;
    return `${res.status} ${e?.errors?.[0]?.reason ?? ''}: ${e?.message ?? body}`.trim();
  } catch {
    return `${res.status}: ${body.slice(0, 300)}`;
  }
}

// ─── 1. Can we see the target, and make a folder in it? ──────────────────

const seen = await fetch(`${DRIVE}/files/${target}?supportsAllDrives=true&fields=id,name,driveId`, { headers: auth });
if (seen.ok) {
  console.log(`Target visible: ${((await seen.json()) as { name: string }).name}`);
} else {
  const reason = await why(seen);
  // A disabled API fails every call the same way; say so once, not as a scope problem.
  if (/accessNotConfigured|has not been used|is disabled/i.test(reason)) {
    console.error(`\nThe Drive API is not enabled for this Google Cloud project:\n  ${reason}`);
    console.error('\nEnable it at the page named above, wait a minute or two, and run this again.');
    process.exit(1);
  }
  console.log(`Target not visible to this token (${reason}) — expected under drive.file; trying to create in it anyway.`);
}

const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
const made = await fetch(`${DRIVE}/files?supportsAllDrives=true&fields=id,name,webViewLink`, {
  method: 'POST',
  headers: { ...auth, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    name: `Post brief upload test ${stamp}`,
    mimeType: 'application/vnd.google-apps.folder',
    parents: [target],
  }),
});
if (!made.ok) {
  const reason = await why(made);
  console.error(`\nCould not create a folder in the target: ${reason}`);
  if (/accessNotConfigured|has not been used|is disabled/i.test(reason)) {
    console.error('The Drive API is not enabled for this Google Cloud project. The message above names the');
    console.error('page to enable it on; enable it, wait a minute, and run this again.');
  } else if (/notFound|insufficient/i.test(reason)) {
    console.error('drive.file cannot reach a folder this app did not create. Grant the wider scope and rerun:');
    console.error('  node scripts/google-oauth.mjs --drive-full');
  }
  process.exit(1);
}
const folder = (await made.json()) as { id: string; name: string; webViewLink: string };
console.log(`Created: ${folder.name}`);

// ─── 2. Resumable sessions, with and without Origin ──────────────────────

interface Session { label: string; name: string; size: number; chunked: boolean; url: string }

async function session(label: string, size: number, chunked: boolean, origin: boolean): Promise<Session | null> {
  const name = `${label} (not a real video).mp4`;
  const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true`, {
    method: 'POST',
    headers: {
      ...auth,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(size),
      ...(origin ? { Origin: ORIGIN } : {}),
    },
    body: JSON.stringify({ name, parents: [folder.id] }),
  });
  const url = res.headers.get('location');
  if (!res.ok || !url) {
    console.error(`  ${label}: could not start a session — ${await why(res)}`);
    return null;
  }
  return { label, name, size, chunked, url };
}

async function sessions(prefix: string): Promise<Session[]> {
  return (await Promise.all([
    session(`${prefix}A one PUT, with Origin`, 25 * MB, false, true),
    session(`${prefix}B one PUT, no Origin`, 2 * MB, false, false),
    session(`${prefix}C chunked, with Origin`, 25 * MB, true, true),
  ])).filter((s): s is Session => s !== null);
}

// ─── 3. A page that uploads them, as a browser would ─────────────────────

function page(list: Session[]): string {
  return `<!doctype html><meta charset="utf-8"><title>Drive upload test</title>
<body style="font:14px system-ui;padding:1.5rem"><h1>Drive upload test</h1><pre id="out">running…</pre>
<script>
const SESSIONS = ${JSON.stringify(list)};
const CHUNK = ${CHUNK};
const out = document.getElementById('out');
function put(url, body, range) {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    let progress = 0;
    x.open('PUT', url);
    if (range) x.setRequestHeader('Content-Range', range);
    x.upload.onprogress = (e) => { progress++; };
    x.onload = () => resolve({ status: x.status, range: x.getResponseHeader('Range'), progressEvents: progress, body: x.responseText.slice(0, 200) });
    x.onerror = () => resolve({ status: x.status, error: 'network error (status 0 = blocked by CORS or dropped)', progressEvents: progress });
    x.send(body);
  });
}
(async () => {
  const results = [];
  for (const s of SESSIONS) {
    const blob = new Blob([new Uint8Array(s.size)], { type: 'video/mp4' });
    const r = { label: s.label, steps: [] };
    if (!s.chunked) {
      r.steps.push(await put(s.url, blob));
    } else {
      for (let start = 0; start < s.size; start += CHUNK) {
        const end = Math.min(start + CHUNK, s.size) - 1;
        r.steps.push(await put(s.url, blob.slice(start, end + 1), 'bytes ' + start + '-' + end + '/' + s.size));
        if (r.steps.at(-1).status === 0) break;
      }
    }
    results.push(r);
    out.textContent = JSON.stringify(results, null, 2);
  }
  await fetch('/result', { method: 'POST', body: JSON.stringify({ agent: navigator.userAgent, results }) });
  out.textContent += '\\n\\nDone — results sent back. You can close this.';
})();
</script>`;
}

interface Run { agent: string; results: { label: string; steps: { status: number; range?: string | null; error?: string; progressEvents: number }[] }[] }

let current: Session[] = [];
let resolveRun: ((r: Run) => void) | null = null;

const server = createServer((req, res) => {
  if (req.method === 'GET' && (req.url === '/' || req.url?.startsWith('/?'))) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page(current));
    return;
  }
  if (req.method === 'POST' && req.url === '/result') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.writeHead(204).end();
      resolveRun?.(JSON.parse(body) as Run);
    });
    return;
  }
  res.writeHead(404).end();
});
await new Promise<void>((r) => server.listen(PORT, r));

function waitForRun(ms: number): Promise<Run | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    resolveRun = (r) => { clearTimeout(t); resolve(r); };
  });
}

function report(run: Run | null, who: string) {
  console.log(`\n── ${who} ──`);
  if (!run) { console.log('  No result came back (timed out).'); return; }
  console.log(`  ${run.agent}`);
  for (const r of run.results) {
    const last = r.steps.at(-1)!;
    const ok = last.status === 200 || last.status === 201;
    console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${r.label}`);
    r.steps.forEach((s, i) => {
      const tag = r.steps.length > 1 ? `chunk ${i + 1}: ` : '';
      console.log(`        ${tag}HTTP ${s.status}${s.error ? ` — ${s.error}` : ''}` +
        `${s.status === 308 ? `, Range header readable: ${s.range ? `yes (${s.range})` : 'NO'}` : ''}` +
        `, upload progress events: ${s.progressEvents}`);
    });
  }
}

// ─── 4. Headless Edge (Chromium) ─────────────────────────────────────────

current = await sessions('');
const profile = mkdtempSync(join(tmpdir(), 'drive-spike-'));
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, ORIGIN], { stdio: 'ignore' });
const edgeExited = new Promise<void>((r) => edge.once('exit', () => r()));
const edgeRun = await waitForRun(180_000);
report(edgeRun, 'Headless Edge (Chromium)');
// Edge keeps writing to its profile while it shuts down, so wait for it to
// exit before removing the profile — and never let tidying up lose a result.
edge.kill();
await Promise.race([edgeExited, new Promise((r) => setTimeout(r, 5000))]);
try {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch {
  console.log(`  (Could not remove the throwaway browser profile at ${profile}; the system clears it.)`);
}

// ─── 5. Optionally Safari (WebKit — what an iPhone runs) ─────────────────

if (process.argv.includes('--safari')) {
  current = await sessions('Safari ');
  console.log('\nOpening Safari…');
  spawnSync('open', ['-a', 'Safari', ORIGIN]);
  report(await waitForRun(300_000), 'Safari (WebKit)');
}
server.close();

// ─── 6. What Drive says actually arrived ─────────────────────────────────

const q = encodeURIComponent(`'${folder.id}' in parents and trashed = false`);
const listed = await fetch(`${DRIVE}/files?q=${q}&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(name,size)`, { headers: auth });
console.log('\n── In the folder, according to Drive ──');
if (!listed.ok) {
  console.log(`  Could not list it: ${await why(listed)}`);
} else {
  const files = ((await listed.json()) as { files: { name: string; size?: string }[] }).files;
  if (!files.length) console.log('  Nothing arrived.');
  for (const f of files.sort((a, b) => a.name.localeCompare(b.name))) {
    console.log(`  ${(Number(f.size ?? 0) / MB).toFixed(1).padStart(6)} MB  ${f.name}`);
  }
}
console.log(`\nFolder: ${folder.webViewLink}`);
console.log('Delete it when you are done looking (or after checking Metricool can see it).\n');
process.exit(0);
