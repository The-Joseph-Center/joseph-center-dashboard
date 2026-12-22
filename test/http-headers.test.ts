import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { JSON_HEADERS } from '../netlify/functions/_lib/http.ts';

const DIR = join(import.meta.dirname, '..', 'netlify', 'functions');
const functions = readdirSync(DIR).filter((f) => f.endsWith('.ts'));
const read = (f: string) => readFileSync(join(DIR, f), 'utf8');

/**
 * Functions that deliberately set their own cache headers instead of importing
 * the shared no-store ones. Both are named here rather than detected, so the
 * opt-out is a reviewed decision and a third one cannot appear quietly.
 *
 *  - analytics-proxy: a private, per-user response it is worth caching for the
 *    session rather than re-fetching on every page view.
 *  - public-links: the only unauthenticated function here. Its body is the
 *    approved link list for josephcentergj.com/links — public, identical for
 *    every caller, and pointless to re-compute per request.
 */
const CACHING_OPT_OUTS = ['analytics-proxy.ts', 'public-links.ts'];

test('the shared JSON headers forbid storing the response', () => {
  assert.equal(JSON_HEADERS['Content-Type'], 'application/json');
  assert.equal(JSON_HEADERS['Cache-Control'], 'no-store');
});

test('no function declares its own JSON headers', () => {
  // Every one of these sits behind Okta. A local
  // `{ 'Content-Type': 'application/json' }` is an authenticated body a
  // browser may cache heuristically and a shared cache may keep.
  const offenders = functions.filter((f) => /const JSON_HEADERS\s*=/.test(read(f)));
  assert.deepEqual(offenders, [], 'import JSON_HEADERS from ./_lib/http instead');
});

test('every function using JSON headers imports the shared ones', () => {
  const missing = functions.filter((f) => {
    if (CACHING_OPT_OUTS.includes(f)) return false;
    const src = read(f);
    return src.includes('JSON_HEADERS') && !/from '\.\/_lib\/http'/.test(src);
  });
  assert.deepEqual(missing, []);
});

test('every caching opt-out exists and is a real file', () => {
  // Otherwise a rename turns the list above into a silent hole in the guard.
  for (const f of CACHING_OPT_OUTS) {
    assert.ok(functions.includes(f), `${f} is listed as an opt-out but does not exist`);
  }
});

test('the auth denial is not cacheable either', () => {
  // A cached 401 is a sign-in that cannot be retried without clearing the
  // cache.
  const src = readFileSync(join(DIR, '_lib', 'verify-okta.ts'), 'utf8');
  const denial = src.slice(src.indexOf('export function denial'));
  assert.match(denial.slice(0, 400), /'Cache-Control': 'no-store'/);
});

test('a function that wants caching says so for itself', () => {
  // An opt-out has to actually declare a Cache-Control, or it has opted out of
  // the shared header and set nothing — which is worse than either choice.
  for (const f of CACHING_OPT_OUTS) {
    const src = read(f);
    assert.ok(!src.includes("from './_lib/http'"), `${f} opts out, so it must not import`);
    assert.match(src, /'Cache-Control': /, `${f} sets no Cache-Control of its own`);
  }
  assert.match(read('analytics-proxy.ts'), /'Cache-Control': 'private, max-age=300'/);
});

/**
 * Functions Netlify runs on a timer. Read from netlify.toml rather than guessed
 * at from the source, because that file is what actually schedules them — and
 * a scheduled function has no caller to authenticate, so it is the one honest
 * reason to have no auth check.
 */
const scheduled = (() => {
  const toml = readFileSync(join(import.meta.dirname, '..', 'netlify.toml'), 'utf8');
  const out = new Set<string>();
  const re = /\[functions\."([^"]+)"\]([\s\S]*?)(?=\n\[|$)/g;
  for (const m of toml.matchAll(re)) {
    if (/^\s*schedule\s*=/m.test(m[2]!)) out.add(`${m[1]!}.ts`);
  }
  return out;
})();

test('netlify.toml really does schedule the functions this suite treats as scheduled', () => {
  // If the regex above ever stops matching, every auth assertion below quietly
  // becomes vacuous. Pin the count so that failure is loud.
  assert.ok(scheduled.size >= 4, `only found ${scheduled.size} scheduled functions in netlify.toml`);
  for (const f of scheduled) {
    assert.ok(functions.includes(f), `netlify.toml schedules ${f}, which does not exist`);
  }
});

test('only the public endpoints skip the auth check', () => {
  // An unauthenticated function on this host is a hole in Okta. Each one that
  // is meant to be open is named here, with why, so another cannot be added
  // without this failing first.
  //   public-links.ts      the /links page on the public site — read-only, public data
  //   volunteer-upload.ts  volunteer photographers, who have no Okta account. It
  //                        checks the secret from a personal link on every
  //                        request, and can only add files for staff review.
  const open = functions.filter(
    (f) => !read(f).includes('verify-okta') && !scheduled.has(f)
  );
  assert.deepEqual(open, ['public-links.ts', 'volunteer-upload.ts']);
});

test('the volunteer endpoint checks its link secret before doing anything', () => {
  const src = read('volunteer-upload.ts');
  const check = src.indexOf('looksLikeSecret(body.t)');
  const lookup = src.indexOf('token_hash = ?');
  assert.ok(check > 0 && lookup > check, 'shape check, then hashed lookup');
  for (const action of ["'start'", "'submit'"]) {
    assert.ok(src.indexOf(`body.action === ${action}`) > src.indexOf("if (status !== 'active')"), `${action} only for an active link`);
  }
});

test('nothing behind Okta is publicly cacheable', () => {
  // A `public,` directive on an authenticated response lets a shared cache
  // hand one person's donor report to the next.
  const offenders = functions.filter(
    (f) => /'Cache-Control': 'public,/.test(read(f)) && f !== 'public-links.ts'
  );
  assert.deepEqual(offenders, []);
});

test('the public endpoint is GET-only and allows cross-origin reads', () => {
  // The public site is a different origin, and the page cannot read the body
  // without the CORS header. GET-only because there is nothing here to write.
  const src = read('public-links.ts');
  assert.match(src, /'Access-Control-Allow-Origin': '\*'/);
  assert.match(src, /statusCode: 405/, 'no method guard');
  assert.ok(!/requireCapability/.test(src), 'the public endpoint must not require auth');
});
