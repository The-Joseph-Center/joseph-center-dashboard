/**
 * Where post brief media lives in the shared drive, and what it is called.
 *
 * ─── Why the labels matter ──────────────────────────────────────────────
 * Posts are built in Metricool, which picks files straight from Drive and
 * cannot see the dashboard. So whether a brief is cleared to post has to be
 * visible in Drive itself, or the consent check can be bypassed just by
 * picking a file. The status is therefore the top-level folder:
 *
 *   Post briefs/
 *     Ready to post/
 *       2026-12-19 · Day Shelter · Dee · milestone · #42/
 *         2026-12-19 Day Shelter Dee 01.jpg
 *     On hold — check first/
 *     Posted/
 *     Not used/                ← set aside on purpose, with a reason
 *     Incoming uploads/        ← files land here until the brief is sent
 *
 * Brief folders start with the event date in year-month-day order, so they
 * sort, then the program and who or what, so Metricool's search finds them.
 * Files carry the same label and a number, so a photo is still recognisable
 * after it has been dragged out of its folder. The brief number ties a folder
 * back to its row in the dashboard.
 *
 * ─── Access ─────────────────────────────────────────────────────────────
 * The Drive token holds `drive.file`: it can only see and change files this
 * app created. Proven against the real shared drive on 2026-12-22 — it cannot
 * see the drive root, but can create in it. So every folder here is one the
 * app made, found by name among its own; folders people make by hand in the
 * same drive are invisible to it and can never collide.
 *
 * Naming is pure and tested. Drive calls take the access token as an
 * argument, so a script can exercise them without the dashboard's sign-in.
 */
import {
  COFFEE_CHAT_PROGRAMS, postability, pruneHidden,
  type Answers, type MediaRef, type PostStatus,
} from './postBrief.ts';
import { SHOT_CATEGORIES, LIBRARY_ROOT } from './photoLibrary.ts';
import { REVIEW_ROOT } from './volunteerUpload.ts';

/** The shared drive's root. Not a secret: it only works for people with access. */
export const SHARED_DRIVE_ID = '0AMw1syIlY9ajUk9PVA';

export const FOLDERS = {
  root: 'Post briefs',
  ready: 'Ready to post',
  hold: 'On hold — check first',
  posted: 'Posted',
  unused: 'Not used',
  incoming: 'Incoming uploads',
} as const;

export type BriefState = 'ready' | 'hold' | 'posted' | 'unused';

/** A Drive folder's link, from its id. */
export const folderUrl = (id: string) => `https://drive.google.com/drive/folders/${id}`;

/** Which folder a freshly sent brief belongs in. Anything short of clear waits. */
export function stateFor(status: PostStatus): 'ready' | 'hold' {
  return status === 'clear' ? 'ready' : 'hold';
}

// ─── Labels ───────────────────────────────────────────────────────────────

/** Shorter program names for labels — searchable, and no slashes. */
const PROGRAM_SHORT: Record<(typeof COFFEE_CHAT_PROGRAMS)[number], string> = {
  'Family Center / Parent Advocacy': 'Family Center',
  'Day Shelter': 'Day Shelter',
  'Food Pantry / Daily Meals': 'Food Pantry',
  'Integrated Financial Services': 'Financial Services',
  'Golden Girls': 'Golden Girls',
  'Events & Outreach': 'Events',
  Other: 'Other',
};

/** Who, as a label may name them. Never more than the post will. */
const UNNAMED: Record<string, string> = {
  Guest: 'a guest',
  'Family Member': 'a family',
  Volunteer: 'a volunteer',
  'Donor / Partner': 'a partner',
  'Staff / Board': 'staff',
  'Community Member': 'a neighbor',
};

const KIND_SHORT: Record<string, string> = {
  milestone: 'milestone',
  event: 'event',
  partner: 'partner',
  need: 'need',
  everyday: 'everyday',
  other: 'story',
};

/** Safe as a Drive name and readable: no slashes or control characters, one space at a time. */
export function tidy(s: string, max = 60): string {
  const t = s.replace(/[\\/\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function programPart(a: Answers): string {
  const picked = Array.isArray(a.programs) ? (a.programs as string[]) : [];
  const names = picked.map((p) =>
    p === 'Other' && str(a.programsOther) ? tidy(str(a.programsOther), 30)
      : PROGRAM_SHORT[p as keyof typeof PROGRAM_SHORT] ?? tidy(p, 30)
  );
  if (names.length === 0) return 'No program';
  return names.length <= 2 ? names.join(' & ') : `${names[0]} & others`;
}

/**
 * Who the brief is about, as far as a label may say.
 *
 * People only ever by first name, and only when the brief says they agreed;
 * otherwise a role ("a guest"). A partner named in agreement is named in
 * full, because a partner is usually a business or a church.
 */
function whoPart(a: Answers): string | null {
  const subject = str(a.subject);
  if (!subject || subject === 'none') return null;
  const name = str(a.subjectName);
  if (a.nameDisplay === 'First name only' && name) {
    return subject === 'Donor / Partner' ? tidy(name, 40) : tidy(name.split(/\s+/)[0]!, 30);
  }
  if (subject === 'Other') return str(a.subjectOther) ? tidy(str(a.subjectOther), 30) : 'someone';
  return UNNAMED[subject] ?? null;
}

/** The brief's folder name: date · program · who · kind · #id */
export function folderLabel(raw: Answers, id: number): string {
  const a = pruneHidden(raw);
  const parts = [
    str(a.eventDate) || 'undated',
    programPart(a),
    whoPart(a),
    KIND_SHORT[str(a.kind)] ?? 'story',
    `#${id}`,
  ].filter(Boolean) as string[];
  return parts.join(' · ');
}

const EXT_FOR_MIME: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/heic': '.heic', 'image/heif': '.heif',
  'image/webp': '.webp', 'image/gif': '.gif',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/3gpp': '.3gp',
};

/** The original's extension, lower-cased, or one from its type. */
export function extensionFor(ref: Pick<MediaRef, 'name' | 'mime'>): string {
  const m = /\.([a-z0-9]{2,5})$/i.exec(ref.name ?? '');
  if (m) return `.${m[1]!.toLowerCase()}`;
  return EXT_FOR_MIME[ref.mime] ?? '';
}

/** A file's name: the brief's date, program and who, then its number. */
export function fileLabel(raw: Answers, index: number, ref: Pick<MediaRef, 'name' | 'mime'>): string {
  const a = pruneHidden(raw);
  const base = [str(a.eventDate) || 'undated', programPart(a), whoPart(a)].filter(Boolean).join(' ');
  return `${base} ${String(index + 1).padStart(2, '0')}${extensionFor(ref)}`;
}

/** Everything the filing step needs, decided before any Drive call is made. */
export function filingPlan(raw: Answers, id: number) {
  const a = pruneHidden(raw);
  const p = postability(a);
  const media = Array.isArray(a.media) ? (a.media as MediaRef[]) : [];
  return {
    state: stateFor(p.status),
    postability: p,
    folder: folderLabel(a, id),
    files: media.map((ref, i) => ({ ref, name: fileLabel(a, i, ref) })),
  };
}

// ─── Drive ────────────────────────────────────────────────────────────────

const API = 'https://www.googleapis.com/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const IN_DRIVE = `supportsAllDrives=true`;

// A plain field, not a constructor parameter property: Node's type stripping,
// which runs the tests, does not support those.
export class DriveError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(token: string, url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json() as { error?: { message?: string } }).error?.message ?? ''; } catch { /* not JSON */ }
    throw new DriveError(`Drive ${res.status}${detail ? `: ${detail}` : ''}`, res.status);
  }
  return res.status === 204 ? (undefined as T) : (res.json() as Promise<T>);
}

/** Drive's query language quotes with single quotes and escapes with backslash. */
const quoted = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/**
 * The folder with this name directly under `parent`, created if it is not
 * there. If two requests race and both create it, the older one wins every
 * later lookup, so files still all end up in one place.
 */
export async function ensureFolder(token: string, parent: string, name: string, description?: string): Promise<string> {
  const q = encodeURIComponent(
    `name = ${quoted(name)} and ${quoted(parent)} in parents and mimeType = '${FOLDER_MIME}' and trashed = false`
  );
  const find = () => call<{ files: { id: string }[] }>(
    token,
    `${API}?q=${q}&corpora=drive&driveId=${SHARED_DRIVE_ID}&includeItemsFromAllDrives=true&${IN_DRIVE}` +
      `&orderBy=createdTime&fields=files(id)`
  );
  const found = await find();
  if (found.files[0]) return found.files[0].id;
  await call(token, `${API}?${IN_DRIVE}&fields=id`, {
    method: 'POST',
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent], ...(description ? { description } : {}) }),
  });
  const again = await find();
  if (!again.files[0]) throw new DriveError(`Created "${name}" but cannot find it`, 500);
  return again.files[0].id;
}

export interface Tree { root: string; ready: string; hold: string; posted: string; unused: string; incoming: string }

/** The whole folder tree, created on first use. */
export async function ensureTree(token: string): Promise<Tree> {
  const root = await ensureFolder(token, SHARED_DRIVE_ID, FOLDERS.root);
  const [ready, hold, posted, unused, incoming] = await Promise.all([
    ensureFolder(token, root, FOLDERS.ready),
    ensureFolder(token, root, FOLDERS.hold),
    ensureFolder(token, root, FOLDERS.posted),
    ensureFolder(token, root, FOLDERS.unused),
    ensureFolder(token, root, FOLDERS.incoming),
  ]);
  return { root, ready, hold, posted, unused, incoming };
}

/**
 * Starts a resumable upload into Incoming and returns the session URL — the
 * only thing the browser receives. It can upload this one file and nothing
 * else, and it expires.
 *
 * `origin` MUST be the page's own origin. Proven 2026-12-22 in Edge and
 * Safari: without it the bytes still reach Drive but the browser is refused
 * the reply, so it reports a failure and retries, making duplicates.
 */
export async function startUpload(
  token: string,
  o: { incoming: string; origin: string; name: string; mime: string; size: number; uploadedBy: string },
): Promise<string> {
  const res = await fetch(`https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&${IN_DRIVE}&fields=id,name,mimeType,size`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': o.mime || 'application/octet-stream',
      'X-Upload-Content-Length': String(o.size),
      Origin: o.origin,
    },
    body: JSON.stringify({
      name: `incoming ${Date.now()} ${tidy(o.name, 100)}`,
      parents: [o.incoming],
      // Who sent it, so a brief can only file its own sender's uploads.
      appProperties: { uploadedBy: o.uploadedBy.toLowerCase(), originalName: tidy(o.name, 100) },
    }),
  });
  const url = res.headers.get('location');
  if (!res.ok || !url) throw new DriveError(`Could not start the upload (${res.status})`, res.status);
  return url;
}

export interface UploadedFile {
  id: string;
  parents?: string[];
  mimeType?: string;
  size?: string;
  appProperties?: Record<string, string>;
}

export function getFile(token: string, id: string): Promise<UploadedFile> {
  return call<UploadedFile>(token, `${API}/${encodeURIComponent(id)}?${IN_DRIVE}&fields=id,parents,mimeType,size,appProperties`);
}

/** Moves a file out of Incoming into its folder, renamed. */
export function fileInto(
  token: string, id: string, from: string, to: string, name: string, description: string,
  appProperties?: Record<string, string>,
) {
  return call(token, `${API}/${encodeURIComponent(id)}?${IN_DRIVE}&addParents=${to}&removeParents=${from}&fields=id`, {
    method: 'PATCH',
    body: JSON.stringify({ name, description, ...(appProperties ? { appProperties } : {}) }),
  });
}

/** Moves a file or folder from one parent to another, keeping its name. */
export function moveInto(token: string, id: string, from: string, to: string) {
  return call(token, `${API}/${encodeURIComponent(id)}?${IN_DRIVE}&addParents=${to}&removeParents=${from}&fields=id`, {
    method: 'PATCH',
    body: '{}',
  });
}

/** Where a folder is, or null if this app cannot see it at all. */
export async function locate(token: string, id: string): Promise<{ parents: string[]; trashed: boolean } | null> {
  try {
    const f = await call<{ parents?: string[]; trashed?: boolean }>(
      token, `${API}/${encodeURIComponent(id)}?${IN_DRIVE}&fields=parents,trashed`
    );
    return { parents: f.parents ?? [], trashed: Boolean(f.trashed) };
  } catch (err) {
    if (err instanceof DriveError && err.status === 404) return null;
    throw err;
  }
}

/** The ids of the (untrashed) folders directly inside `parent`. */
export async function childFolders(token: string, parent: string): Promise<string[]> {
  const ids: string[] = [];
  let page = '';
  do {
    const q = encodeURIComponent(`${quoted(parent)} in parents and mimeType = '${FOLDER_MIME}' and trashed = false`);
    const r = await call<{ files: { id: string }[]; nextPageToken?: string }>(
      token,
      `${API}?q=${q}&corpora=drive&driveId=${SHARED_DRIVE_ID}&includeItemsFromAllDrives=true&${IN_DRIVE}` +
        `&pageSize=1000&fields=nextPageToken,files(id)${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`
    );
    ids.push(...r.files.map((f) => f.id));
    page = r.nextPageToken ?? '';
  } while (page);
  return ids;
}

/**
 * Files a brief's media: its folder in the status folder, and every file
 * moved in from Incoming and renamed.
 *
 * Safe to run again on a brief that half-filed: the folder is found by name
 * rather than created twice, files already in it are left alone, and a file
 * that is in neither place is reported rather than failing the rest.
 */
export async function fileBrief(
  token: string,
  tree: Tree,
  plan: ReturnType<typeof filingPlan>,
  id: number,
  sender: string,
): Promise<{ folderId: string; folderUrl: string; missing: string[] }> {
  const folderId = await ensureFolder(token, tree[plan.state], plan.folder, `Post brief #${id}, sent by ${sender}.`);
  const missing: string[] = [];
  for (const f of plan.files) {
    const where = await locate(token, f.ref.id);
    if (where && !where.trashed && where.parents.includes(folderId)) continue;
    if (!where || where.trashed || !where.parents.includes(tree.incoming)) {
      missing.push(f.ref.name || f.name);
      continue;
    }
    await fileInto(token, f.ref.id, tree.incoming, folderId, f.name,
      `Post brief #${id} · original name: ${f.ref.name || 'unknown'} · sent by ${sender}`);
  }
  return { folderId, folderUrl: folderUrl(folderId), missing };
}

// ─── The photo library ────────────────────────────────────────────────────

export interface Library { root: string; folders: Record<string, string> }

/** "Library — use any time" and one folder per shot-list category, created on first use. */
export async function ensureLibrary(token: string): Promise<Library> {
  const root = await ensureFolder(token, SHARED_DRIVE_ID, LIBRARY_ROOT);
  const ids = await Promise.all(SHOT_CATEGORIES.map((c) => ensureFolder(token, root, c.folder)));
  return { root, folders: Object.fromEntries(SHOT_CATEGORIES.map((c, i) => [c.id, ids[i]!])) };
}

export interface MediaFile { id: string; name: string; mimeType: string; createdTime: string; appProperties?: Record<string, string> }

/** The (untrashed) files directly inside `parent` that this app can see, newest first. */
export async function listMedia(token: string, parent: string): Promise<MediaFile[]> {
  const out: MediaFile[] = [];
  let page = '';
  do {
    const q = encodeURIComponent(`${quoted(parent)} in parents and mimeType != '${FOLDER_MIME}' and trashed = false`);
    const r = await call<{ files: MediaFile[]; nextPageToken?: string }>(
      token,
      `${API}?q=${q}&corpora=drive&driveId=${SHARED_DRIVE_ID}&includeItemsFromAllDrives=true&${IN_DRIVE}` +
        `&orderBy=createdTime desc&pageSize=1000&fields=nextPageToken,files(id,name,mimeType,createdTime,appProperties)` +
        (page ? `&pageToken=${encodeURIComponent(page)}` : '')
    );
    out.push(...r.files);
    page = r.nextPageToken ?? '';
  } while (page);
  return out;
}

/** Copies a file into `to` under a new name. The original stays where it was. */
export function copyInto(
  token: string, id: string, to: string, name: string, description: string, appProperties: Record<string, string>,
) {
  return call<{ id: string }>(token, `${API}/${encodeURIComponent(id)}/copy?${IN_DRIVE}&fields=id`, {
    method: 'POST',
    body: JSON.stringify({ name, parents: [to], description, appProperties }),
  });
}

// ─── Volunteer uploads ────────────────────────────────────────────────────

/** "Volunteer uploads — review first", at the top of the shared drive, outside the library. */
export function ensureReview(token: string): Promise<string> {
  return ensureFolder(token, SHARED_DRIVE_ID, REVIEW_ROOT);
}

/** Creates a folder under `parent` (no find-first — each send gets its own). */
export async function createFolder(token: string, parent: string, name: string, description: string): Promise<string> {
  const r = await call<{ id: string }>(token, `${API}?${IN_DRIVE}&fields=id`, {
    method: 'POST',
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent], description }),
  });
  return r.id;
}

/** Sends a file or folder to the shared drive's trash — recoverable there for 30 days. */
export function trashFile(token: string, id: string) {
  return call(token, `${API}/${encodeURIComponent(id)}?${IN_DRIVE}&fields=id`, {
    method: 'PATCH',
    body: JSON.stringify({ trashed: true }),
  });
}

// ─── Incoming clean-up ────────────────────────────────────────────────────

/** Every (untrashed) file in `parent` this app can see, with who uploaded it. */
export async function listUploads(token: string, parent: string): Promise<{ id: string; name: string; createdTime: string; uploadedBy: string | null }[]> {
  const out: { id: string; name: string; createdTime: string; uploadedBy: string | null }[] = [];
  let page = '';
  do {
    const q = encodeURIComponent(`${quoted(parent)} in parents and mimeType != '${FOLDER_MIME}' and trashed = false`);
    const r = await call<{ files: { id: string; name: string; createdTime: string; appProperties?: Record<string, string> }[]; nextPageToken?: string }>(
      token,
      `${API}?q=${q}&corpora=drive&driveId=${SHARED_DRIVE_ID}&includeItemsFromAllDrives=true&${IN_DRIVE}` +
        `&pageSize=1000&fields=nextPageToken,files(id,name,createdTime,appProperties)` +
        (page ? `&pageToken=${encodeURIComponent(page)}` : '')
    );
    out.push(...r.files.map((f) => ({ id: f.id, name: f.name, createdTime: f.createdTime, uploadedBy: f.appProperties?.uploadedBy ?? null })));
    page = r.nextPageToken ?? '';
  } while (page);
  return out;
}
