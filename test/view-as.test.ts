import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  VIEW_AS_ROLES, mayViewAs, viewAsChoices, effectiveGroups, canViewAs,
} from '../src/lib/viewAs.ts';
import { capabilitiesFor, formsFor, RULES, type Capability } from '../src/lib/capabilities.ts';

// The real combinations, from docs/processes/jc-tech-marketing-roles.md.
const ERIC = ['Web Developer', 'System Administrator', 'jc-dashboard-admins', 'Social Media & Content'];
const MONA = ['Executive Director', 'jc-dashboard-admins', 'Intake Specialist'];
const LESLIE = ['Social Media & Content'];

test('the developer may view as every role', () => {
  assert.deepEqual(viewAsChoices(ERIC).map((r) => r.id), VIEW_AS_ROLES.map((r) => r.id));
});

test('nobody else may view as anyone, admins included', () => {
  for (const real of [MONA, LESLIE, ['Front Desk'], []]) {
    assert.equal(canViewAs(real), false, real.join(','));
    assert.deepEqual(viewAsChoices(real), []);
  }
});

test('a role never unlocks more than the real account has', () => {
  for (const role of viewAsChoices(ERIC)) {
    const mine = capabilitiesFor(ERIC);
    for (const c of capabilitiesFor(role.groups)) assert.ok(mine.includes(c), `${role.id}: ${c}`);
    for (const f of formsFor(role.groups)) assert.ok(formsFor(ERIC).includes(f), `${role.id}: ${f}`);
  }
});

test('a developer who is not an admin is refused roles that would widen access', () => {
  const devOnly = ['Web Developer'];
  const ids = viewAsChoices(devOnly).map((r) => r.id);
  // Leadership carries the admin group (billing, staff); content carries analytics.
  for (const wider of ['executive-director', 'operations-director', 'content']) {
    assert.ok(!ids.includes(wider), wider);
  }
  // Event Coordinator unlocks nothing new by capability, but its duty rows are
  // matched on a group this account lacks and it is not an admin to see them all.
  assert.ok(!ids.includes('events'));
  // An empty role only ever narrows.
  assert.ok(ids.includes('staff'));
});

test('effectiveGroups: an allowed role replaces the groups entirely', () => {
  const r = effectiveGroups(ERIC, 'front-desk');
  assert.deepEqual(r.groups, ['Front Desk']);
  assert.equal(r.viewingAs?.id, 'front-desk');
  // The narrowing is real: the developer's capabilities are gone.
  const caps = capabilitiesFor(r.groups);
  for (const c of ['access', 'billing', 'content', 'taxData'] as Capability[]) assert.ok(!caps.includes(c), c);
});

test('effectiveGroups: unknown, missing or disallowed requests leave the real groups', () => {
  for (const asked of [undefined, null, '', 'Web Developer', 'jc-dashboard-admins', 'nonsense']) {
    const r = effectiveGroups(ERIC, asked);
    assert.deepEqual(r.groups, ERIC);
    assert.equal(r.viewingAs, null);
  }
  // A non-developer asking for a narrower role is ignored, not obeyed.
  assert.deepEqual(effectiveGroups(MONA, 'front-desk').groups, MONA);
});

test('the client cannot hand over groups: the role table is the only source', () => {
  const r = effectiveGroups(ERIC, 'executive-director');
  r.groups.push('Web Developer');
  assert.deepEqual(effectiveGroups(ERIC, 'executive-director').groups, ['Executive Director', 'jc-dashboard-admins']);
});

test('role ids are unique and every role names only groups the rules know', () => {
  const ids = VIEW_AS_ROLES.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  const known = new Set(Object.values(RULES).flatMap((v) => (v === '*' ? [] : v)));
  for (const r of VIEW_AS_ROLES) for (const g of r.groups) assert.ok(known.has(g), `${r.id}: ${g}`);
});

test('server: verifyRequest applies View as before returning groups', () => {
  const src = readFileSync(new URL('../netlify/functions/_lib/verify-okta.ts', import.meta.url), 'utf8');
  assert.match(src, /effectiveGroups\(real, asked\)/);
  // isAdmin must come from the effective groups, not the token's.
  assert.match(src, /isAdmin: groupsAreAdmin\(groups\)/);
  assert.ok(!/groupsAreAdmin\(real\)/.test(src));
});

test('client: apiFetch sends the View as header', () => {
  const src = readFileSync(new URL('../src/lib/api.ts', import.meta.url), 'utf8');
  assert.match(src, /viewAsHeaders\(\)/);
});

test('sidebar: every link belongs to a declared section', () => {
  const src = readFileSync(new URL('../src/components/layout/DashboardSidebar.vue', import.meta.url), 'utf8');
  const declared = new Set([...src.matchAll(/\{ id: '([a-z]+)', title:/g)].map((m) => m[1]));
  const links = [...src.matchAll(/\{ to: '([^']+)'[^\n]*?section: '([a-z]+)'/g)];
  const all = [...src.matchAll(/\{ to: '([^']+)', label:/g)];
  assert.ok(all.length >= 20);
  assert.equal(links.length, all.length, 'a nav item without a section');
  for (const [, to, sec] of links) assert.ok(declared.has(sec), `${to}: ${sec}`);
});
