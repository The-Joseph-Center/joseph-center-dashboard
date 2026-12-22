/**
 * Clearing out "Incoming uploads": what to trash, and what must never be.
 *
 * Every upload — from the story form, the photo library, or a volunteer's
 * link — lands in Incoming first and is moved out when it is sent. A file
 * still there was uploaded and then never sent: a tab closed, a photo
 * removed before sending, a draft abandoned.
 *
 * ─── Why 14 days ────────────────────────────────────────────────────────
 * The story form keeps a draft, uploads included, so someone can start on
 * Monday and send on Friday. Two weeks leaves room for that and a week off.
 *
 * ─── What is never trashed ──────────────────────────────────────────────
 *   • files a story names whose filing failed or never finished — they are
 *     waiting for "Try filing again"
 *   • files from a volunteer link with a send whose filing failed — their ids
 *     are not recorded, so everything from that link is kept until the send is
 *     dealt with
 *
 * Trash, not delete: the shared drive keeps trashed files for 30 days, so
 * anything removed by mistake can be restored.
 *
 * Pure: the scheduled function gathers the facts and applies the plan.
 */

export const GRACE_DAYS = 14;

/** Never more than this in one run — if something has gone wrong, stop small. */
export const MAX_PER_RUN = 500;

export interface IncomingFile {
  id: string;
  name: string;
  createdTime: string;
  uploadedBy: string | null;
}

export interface Protected {
  /** Drive ids named by stories still waiting to be filed. */
  fileIds: Set<string>;
  /** Uploader tags (link:N) with a volunteer send still waiting to be filed. */
  uploaders: Set<string>;
}

export type Kept = { file: IncomingFile; reason: 'recent' | 'story-waiting' | 'volunteer-waiting' | 'over-limit' };

export function cleanupPlan(files: IncomingFile[], now: Date, keep: Protected, graceDays = GRACE_DAYS) {
  const cutoff = now.getTime() - graceDays * 86_400_000;
  const trash: IncomingFile[] = [];
  const kept: Kept[] = [];
  // Oldest first, so a capped run removes the stalest.
  const sorted = files.slice().sort((a, b) => a.createdTime.localeCompare(b.createdTime));
  for (const f of sorted) {
    const created = Date.parse(f.createdTime);
    if (Number.isNaN(created) || created > cutoff) kept.push({ file: f, reason: 'recent' });
    else if (keep.fileIds.has(f.id)) kept.push({ file: f, reason: 'story-waiting' });
    else if (f.uploadedBy && keep.uploaders.has(f.uploadedBy)) kept.push({ file: f, reason: 'volunteer-waiting' });
    else if (trash.length >= MAX_PER_RUN) kept.push({ file: f, reason: 'over-limit' });
    else trash.push(f);
  }
  return { trash, kept };
}

/** Media ids a story's stored answers name. Tolerates anything malformed. */
export function mediaIdsOf(answersJson: string): string[] {
  try {
    const a = JSON.parse(answersJson) as { media?: unknown };
    return Array.isArray(a.media)
      ? a.media.map((m) => (m && typeof m === 'object' ? (m as { id?: unknown }).id : null)).filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}
