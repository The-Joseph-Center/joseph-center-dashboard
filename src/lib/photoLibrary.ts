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
