/**
 * The photo library: what JC keeps on hand to post any time of year.
 *
 * One source for two things that must agree — the folders in the shared
 * drive's "Library — use any time" area, and the shot list handed to
 * volunteer photographers (scripts/photo-shot-list.ts renders it as a PDF).
 * A photographer told to shoot "Food Pantry" and a folder called "Pantry"
 * is how files end up where nobody looks.
 *
 * ─── Why these numbers ──────────────────────────────────────────────────
 * JC posts four times a week. The library is the fallback when no brief
 * came in for a slot, so it should hold enough distinct material to go
 * months without repeating a photo. Golden Girls is weighted up because
 * Tuesday is its slot every week; video is weighted toward the programs
 * that suit Monday's reels.
 *
 * ─── Dignity and reuse ──────────────────────────────────────────────────
 * A library photo is reused for a year or more, and a guest's circumstances
 * change in that time. So the list leans on shots that show the work without
 * showing a recognizable guest — hands, backs, the room, the food, the
 * building — and every recognizable guest needs staff to confirm a release.
 * Integrated Financial Services never shows a client at all.
 */

export interface ShotCategory {
  id: string;
  /** The folder name in the shared drive. Also the heading on the shot list. */
  folder: string;
  /** Distinct photos to aim for. */
  photos: number;
  /** Distinct video clips to aim for. */
  clips: number;
  /** Specific shots worth getting. */
  shots: string[];
  /** A caution particular to this program, if any. */
  caution?: string;
}

export const SHOT_CATEGORIES: ShotCategory[] = [
  {
    id: 'building',
    folder: 'The building & team',
    photos: 20,
    clips: 3,
    shots: [
      'The front of the building with the sign, once in each season',
      'The entrance and front desk, ready to open',
      'Staff at work — at a desk, on the phone, talking with a volunteer',
      'Mona, a natural portrait and a few candid shots',
      'The whole team together',
      'Volunteers arriving, signing in, setting up',
    ],
  },
  {
    id: 'day-shelter',
    folder: 'Day Shelter',
    photos: 25,
    clips: 5,
    shots: [
      'The room set up and ready before the doors open',
      'Coffee being poured; hands around a warm mug',
      'A meal being served — hands and plates, not faces',
      'Volunteers and staff behind the counter',
      'Small details: a donated coat on a hanger, a welcome sign, a fresh pot of coffee',
      'A wide shot of the room in use, taken so no one is identifiable',
    ],
  },
  {
    id: 'food-pantry',
    folder: 'Food Pantry & Daily Meals',
    photos: 25,
    clips: 5,
    shots: [
      'Shelves fully stocked',
      'Fresh produce close up',
      'Volunteers sorting donations and packing bags',
      'A full bag handed across — hands only',
      'A donation drop-off from a business or church group (with their agreement)',
      'Meal prep in the kitchen',
    ],
  },
  {
    id: 'family-center',
    folder: 'Family Center',
    photos: 20,
    clips: 4,
    shots: [
      "The children's corner — toys, books, a drawing on the wall",
      'Backpacks and school supplies laid out',
      'A parent and staff member talking, from behind or the side',
      'Hands helping with homework or a puzzle',
      'Family events and activities, with permission',
    ],
    caution:
      "No child's face without a parent or guardian's permission, confirmed by staff first. " +
      'Hands, backs and shots from behind work beautifully here.',
  },
  {
    id: 'golden-girls',
    folder: 'Golden Girls',
    photos: 30,
    clips: 6,
    shots: [
      'Women gathered together — conversation, laughter, coffee',
      'Group activities, classes and outings',
      'Graduations and milestones',
      'Portraits of participants who would like one',
      'Small details: hands, a shared meal, a handwritten note',
    ],
  },
  {
    id: 'ifs',
    folder: 'Integrated Financial Services',
    photos: 10,
    clips: 1,
    shots: [
      'Staff at their desks',
      'The office and meeting space',
      'A staff member on the phone or at a computer, screen not visible',
    ],
    caution:
      'Never photograph a client of this program, and never any paperwork, screen, mail or ' +
      'envelope — names and account numbers are easy to read in a high-resolution photo.',
  },
  {
    id: 'seasons',
    folder: 'Seasons & holidays',
    photos: 30,
    clips: 6,
    shots: [
      'Thanksgiving: food drives, meal prep, the meal being served',
      'Angel Tree: the tree, tags, wrapped gifts, volunteers sorting',
      'Giving Tuesday: staff and volunteers with a sign or a thank-you',
      'Easter baskets being filled',
      'Back to school: backpacks and supplies',
      'Weather: the first snow on the building, a hot summer day with water being handed out',
    ],
  },
];

/** Rules every volunteer photographer follows. Short enough to remember. */
export const PHOTO_RULES: string[] = [
  'Check with staff before photographing anyone recognizable. Most guests have signed a media release, but staff will confirm it.',
  "No child's face without a parent or guardian's permission, confirmed by staff.",
  'Ask, every time. If someone says no or turns away, that is the answer.',
  'Never photograph paperwork, screens, mail, license plates or anything with a name or address on it.',
  'Show people at their best: not sleeping, not upset, not eating mid-bite, not waiting in a line.',
  'Hands, backs, wide shots and details tell the story without showing a face — they are some of our most useful photos.',
];

/** How to shoot, so the files work on every platform. */
export const PHOTO_SPECS: { label: string; text: string }[] = [
  { label: 'Photos', text: 'Full resolution, no filters, natural light where you can. Take a few of each so we can pick.' },
  { label: 'Orientation', text: 'Mostly horizontal, plus some vertical of anything good. Leave room around the subject — posts get cropped square.' },
  { label: 'Video', text: 'Vertical (phone held upright), 10–30 seconds, held steady. One action per clip.' },
  { label: 'Sound', text: 'Room sound is fine. No music — we add it later, and music can get a post taken down.' },
];

export const totals = () =>
  SHOT_CATEGORIES.reduce((t, c) => ({ photos: t.photos + c.photos, clips: t.clips + c.clips }), { photos: 0, clips: 0 });

// ─── The library in the shared drive ──────────────────────────────────────
//
// "Library — use any time/" sits at the top of the shared drive beside "Post
// briefs/", with one folder per category above, named exactly as the shot
// list heads them. Metricool picks from these folders directly.
//
// The app holds `drive.file`, so it sees only files it put there itself.
// Files dropped into these folders by hand are still in Drive and usable from
// Metricool, but the dashboard cannot count them — so adding through the
// dashboard is the way that keeps the counts honest.

export const LIBRARY_ROOT = 'Library — use any time';

export function category(id: string): ShotCategory | undefined {
  return SHOT_CATEGORIES.find((c) => c.id === id);
}

/**
 * A library file's name: category, the month it was added, a number.
 * "Day Shelter 2026-12 007.jpg" — searchable by program in Metricool, and
 * still recognizable once dragged out of its folder.
 */
export function libraryFileName(cat: ShotCategory, added: Date, n: number, ext: string): string {
  const month = `${added.getFullYear()}-${String(added.getMonth() + 1).padStart(2, '0')}`;
  return `${cat.folder} ${month} ${String(n).padStart(3, '0')}${ext}`;
}

/** Whether a photo can be recognized, and on what grounds it may be reused. */
export const RECOGNIZABLE_OPTIONS = [
  { value: 'no', label: 'Nobody can be recognized', hint: 'Hands, backs, the room, the food, the building.' },
  { value: 'release', label: 'Yes, and everyone recognizable has agreed', hint: 'A guest with a media release on file, or staff and volunteers who said yes.' },
  { value: 'unsure', label: "Yes, and I'm not sure everyone has agreed", hint: '' },
] as const;

export const CHILDREN_OPTIONS = [
  { value: 'none', label: 'No children', hint: '' },
  { value: 'guardian', label: 'Yes, and a parent or guardian agreed to ongoing use', hint: '' },
  { value: 'unsure', label: "Yes, and I'm not sure a parent or guardian agreed", hint: '' },
] as const;

export type Recognizable = (typeof RECOGNIZABLE_OPTIONS)[number]['value'];
export type Children = (typeof CHILDREN_OPTIONS)[number]['value'];

/**
 * Whether a batch may go into the library. Stricter than a one-off post: a
 * library photo is reused for a year or more, by whoever is posting that day,
 * long after anyone remembers who agreed to what.
 */
export function libraryConsent(recognizable: string, children: string): { ok: true; note: string } | { ok: false; reason: string } {
  const r = RECOGNIZABLE_OPTIONS.find((o) => o.value === recognizable);
  const c = CHILDREN_OPTIONS.find((o) => o.value === children);
  if (!r) return { ok: false, reason: 'Say whether anyone can be recognized.' };
  if (!c) return { ok: false, reason: 'Say whether any children are in them.' };
  if (r.value === 'unsure') return { ok: false, reason: 'Check with the people in them first — or pick photos where nobody can be recognized.' };
  if (c.value === 'unsure') return { ok: false, reason: "Leave out photos with children until a parent or guardian's OK is confirmed." };
  return { ok: true, note: `${r.label}. ${c.label}.` };
}

/** Counts by kind, from Drive's MIME types. */
export function countMedia(files: { mimeType: string }[]): { photos: number; clips: number } {
  let photos = 0, clips = 0;
  for (const f of files) {
    if (f.mimeType.startsWith('image/')) photos++;
    else if (f.mimeType.startsWith('video/')) clips++;
  }
  return { photos, clips };
}

/** The story form's program names → library category, for a suggested default. */
const CATEGORY_FOR_PROGRAM: Record<string, string> = {
  'Family Center / Parent Advocacy': 'family-center',
  'Day Shelter': 'day-shelter',
  'Food Pantry / Daily Meals': 'food-pantry',
  'Integrated Financial Services': 'ifs',
  'Golden Girls': 'golden-girls',
  'Events & Outreach': 'seasons',
};

/** Where a story's photos most likely belong; the person copying them can change it. */
export function suggestCategory(programs: unknown): string {
  const list = Array.isArray(programs) ? programs : [];
  for (const p of list) if (typeof p === 'string' && CATEGORY_FOR_PROGRAM[p]) return CATEGORY_FOR_PROGRAM[p]!;
  return 'building';
}
