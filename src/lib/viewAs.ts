/**
 * "View as" — the Web Developer sees the dashboard as another role would.
 *
 * Built for training: one person in front of the room switching between what
 * Front Desk, a program director, the content team and leadership each see,
 * without borrowing anyone's login.
 *
 * Imported by BOTH the SPA and the Netlify Functions, like capabilities.ts.
 * The SPA sends the chosen role's id in a header; verify-okta swaps the
 * token's groups for the role's groups before any Function checks anything.
 * So the pages show what the role can reach, and the Functions answer as they
 * would for the role — the Submissions inbox lists that role's forms, not
 * every form.
 *
 * Two rules make it safe:
 *
 *  1. The client never names groups. It names a role from the fixed table
 *     below, and the server looks the groups up. An unknown id is ignored.
 *  2. It only ever narrows. A role is allowed only when everything it unlocks
 *     — capabilities, forms, and which duty rows are visible — the real
 *     account already has (`mayViewAs`). Otherwise the header is ignored and
 *     the request runs as the real account, never as more.
 *
 * It shows a ROLE, not a person: pages that show "your" data (the Overview's
 * staff card, for one) still show the real person's.
 */
import {
  ADMIN_GROUP,
  capabilitiesFor,
  formsFor,
  isAdmin,
} from './capabilities.ts';

export const VIEW_AS_HEADER = 'x-view-as';
/** sessionStorage, not localStorage: survives a refresh, ends with the tab. */
export const VIEW_AS_STORAGE_KEY = 'jc-view-as';

/** Whoever holds this group may use View as. One person today. */
export const VIEW_AS_GROUP = 'Web Developer';

export interface ViewAsRole {
  id: string;
  label: string;
  /** Who is in the role today, when naming them helps — a hint, not part of the rule. */
  who: string;
  groups: string[];
}

/**
 * Real group combinations, from the roles document. Leadership is listed with
 * the admin group because that is what Mona and Shawna actually hold; showing
 * the Executive Director group on its own would be a view nobody has.
 */
export const VIEW_AS_ROLES: ViewAsRole[] = [
  { id: 'executive-director', label: 'Executive Director', who: 'Mona', groups: ['Executive Director', ADMIN_GROUP] },
  { id: 'operations-director', label: 'Operations Director', who: 'Shawna', groups: ['Operational Director', ADMIN_GROUP] },
  { id: 'content', label: 'Social Media & Content', who: 'Leslie, Khira', groups: ['Social Media & Content'] },
  { id: 'events', label: 'Event Coordinator', who: 'Marsha', groups: ['Event Coordinator'] },
  { id: 'program-director', label: 'Program director', who: 'Breawna, Jennifer, Marty, Penny', groups: ['Director'] },
  { id: 'front-desk', label: 'Front Desk', who: '', groups: ['Front Desk'] },
  { id: 'staff', label: 'Any staff member', who: '', groups: [] },
];

export function viewAsRole(id: string | null | undefined): ViewAsRole | null {
  if (!id) return null;
  return VIEW_AS_ROLES.find((r) => r.id === id) ?? null;
}

const norm = (s: string) => s.trim().toLowerCase();
const within = <T>(part: T[], whole: T[]) => part.every((x) => whole.includes(x));

/**
 * Whether `real` may view as `role` — holds the View as group, and the role
 * unlocks nothing the real account does not already have.
 */
export function mayViewAs(real: string[], role: ViewAsRole): boolean {
  const mine = new Set(real.map(norm));
  if (!mine.has(norm(VIEW_AS_GROUP))) return false;
  if (!within(capabilitiesFor(role.groups), capabilitiesFor(real))) return false;
  if (!within(formsFor(role.groups), formsFor(real))) return false;
  if (isAdmin(role.groups) && !isAdmin(real)) return false;
  // Duty rows are matched on group name, with admins seeing all of them. A
  // role group the real account lacks could reveal rows it cannot see, unless
  // the real account is an admin and sees every row anyway.
  if (!isAdmin(real) && !role.groups.every((g) => mine.has(norm(g)))) return false;
  return true;
}

/** The roles this account may choose from — empty for everyone but the developer. */
export function viewAsChoices(real: string[]): ViewAsRole[] {
  return VIEW_AS_ROLES.filter((r) => mayViewAs(real, r));
}

/**
 * The groups to act on: the role's when the request is allowed, otherwise the
 * real ones. Never a mix, and never anything the client wrote.
 */
export function effectiveGroups(
  real: string[],
  requested: string | null | undefined
): { groups: string[]; viewingAs: ViewAsRole | null } {
  const role = viewAsRole(requested);
  if (!role || !mayViewAs(real, role)) return { groups: real, viewingAs: null };
  return { groups: [...role.groups], viewingAs: role };
}

/** For the sidebar badge and the Access page: whether this account can use it at all. */
export function canViewAs(real: string[]): boolean {
  return viewAsChoices(real).length > 0;
}
