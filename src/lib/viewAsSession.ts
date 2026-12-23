/**
 * The browser half of View as: where the chosen role is kept between pages.
 *
 * sessionStorage so a refresh keeps the role (the presenter reloads a page
 * mid-demo and stays in it) but closing the tab ends it — nobody opens the
 * dashboard tomorrow still looking at Front Desk's view.
 *
 * This is only what the browser asks for. The server decides whether to honour
 * it (src/lib/viewAs.ts), so editing this value by hand gains nothing.
 */
import { VIEW_AS_STORAGE_KEY, VIEW_AS_HEADER } from '@/lib/viewAs';

export function storedViewAs(): string | null {
  try {
    return sessionStorage.getItem(VIEW_AS_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Start or stop viewing as a role, then reload into it. A full load rather
 * than a reactive switch: every store and page cached what it fetched as the
 * previous role, and a fresh start is the one way to be sure nothing from that
 * view lingers on screen.
 */
export function switchViewAs(id: string | null, to = '/'): void {
  if (id) sessionStorage.setItem(VIEW_AS_STORAGE_KEY, id);
  else sessionStorage.removeItem(VIEW_AS_STORAGE_KEY);
  window.location.assign(to);
}

/** Added to every call to our own Functions by apiFetch. */
export function viewAsHeaders(): Record<string, string> {
  const id = storedViewAs();
  return id ? { [VIEW_AS_HEADER]: id } : {};
}
