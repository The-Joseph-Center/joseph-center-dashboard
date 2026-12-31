# Social cards

Designed images for JC's Facebook, Instagram and LinkedIn posts: stat cards, statements and calls to action. Each card is a small JSON file. A script turns it into upload-ready PNGs in the brand colours and fonts, and refuses to make one that breaks a rule.

Full spec: `docs/social-image-system-code-handoff.md` in the workspace.

## Commands

Run from the `dashboard/` folder.

```
pnpm social:render social-cards/2027/01-jan/2027-01-06_wed_plates-served.json   # one card
pnpm social:render --month 2027-01                                              # a month
pnpm social:render --all                                                        # everything
pnpm social:mix 2027-01                                                         # people-vs-cards report
```

Rendering needs Chrome or Edge installed (it uses whichever it finds; set `CHROME_PATH` to choose). Nothing is downloaded, and no network is used.

## Making a card

1. Copy an existing card JSON into the month folder and rename it for the **post date**: `2027-01-13_wed_topic-words.json`.
2. Change the words in `data`, plus `post_date`, `platforms`, `outputs` and `alt_text`.
3. If the card states a figure or a fact, point `source.fact` at its id in `FACTS` (`src/lib/socialStandards.ts`). Add the fact there first if it is new.
4. Run `pnpm social:render` on it. Files appear in a folder for that post inside the month's `export/` folder, for example `export/2027-01-16_sat_one-conversation/`.
5. Look at them, then upload them to the shared drive and attach them in Metricool. Paste the alt text the script prints.

A newline (`\n`) in any text forces a line break, for example between two sentences.

## Templates

| Template | `data` fields | Use |
|---|---|---|
| `stat` | `figure_prefix` (optional), `figure`, `label`, `tagline` (optional), `footer_url` | One big number |
| `statement` | `headline` (14 words or fewer), `subline` (optional), `footer_url` | One sentence |
| `cta` | `headline`, `action_line`, `footer_url`; optional `subline` (a short line between the rule and the action) | Follow / give / volunteer closer |

Templates live in `_templates/`: one HTML file each, sharing `base.css`. Sizes per ratio are in `scripts/social-cards/render.ts`.

## Which file goes where

- **LinkedIn** always gets its own landscape file, `_li_191x100` (1200×627, LinkedIn's guideline), whatever `outputs` lists.
- **Facebook and Instagram** share the `outputs` sizes (`4x5`, `1x1`). Preview both in Metricool and pick per platform.
- With a carousel, Instagram gets the slides instead, so the `outputs` files serve Facebook only and are tagged `_fb_`.

The renderer prints which platforms each file is for.

## File names

```
{YYYY-MM-DD}_{day}_{slug}[_{platform}]_{ratio}[_s{n}]_v{nn}[_UNVERIFIED].png
```

| Part | Rule |
|---|---|
| `YYYY-MM-DD` | The post date, not the day it was made |
| `day` | `mon`–`sat`. Sundays are refused; Fridays are YouTube only, so FB/IG/LI cards on a Friday are refused too |
| `slug` | 2–4 lowercase words joined by hyphens, about the **topic**. Never a person's name |
| `platform` | `fb`, `ig` or `li` when a file is for one platform only. Every carousel slide is Instagram-only, so every slide has `ig` |
| `ratio` | `4x5` (1080×1350), `1x1` (1080×1080), `16x9` (1920×1080), `191x100` (1200×627, LinkedIn) |
| `s{n}` | Carousel slide number |
| `v{nn}` | Version. Re-rendering never overwrites: the old file moves to the post folder's `_old/` and the new one gets the next number. An image that comes out identical keeps its file and version |
| `_UNVERIFIED` | The card states a fact that isn't verified yet. **Don't post these** |

The rules are code (`src/lib/cardNaming.ts`) with tests, so a bad name fails before a file is written.

## What the renderer refuses

It exits with an error, and writes nothing for that card, when:

- a field is missing or doesn't belong to the template, or a headline is over 14 words;
- text uses wording the social standards reject (such as "100% donor funded") or a retired figure (such as 1,200 served);
- a figure appears with no `source`, the source names an unknown or retired fact, or the card says `"verified"` without the fact being verified in `FACTS` **and** `verified_by` / `verified_on` filled in;
- text still overflows at its minimum size (it shrinks text first; it never clips);
- text is under 32 px, or fails contrast (Gold on Deep Green only at 48 px and up);
- anything reaches into the margins, or into the 34 px strips Instagram's 3:4 profile grid trims off a 4x5;
- a font fails to load (no silent fallback), or the logo would be upscaled.

## Verifying a figure

When a figure is confirmed:

1. Update the fact in `FACTS` (`src/lib/socialStandards.ts`): the claim, `confidence: 'verified'`, `source` and `verifiedOn`. Run `pnpm test`. This one edit also updates the cheat sheet and the caption linter.
2. In the card JSON, update the figure and wording, fill in `source.verified_by` and `source.verified_on`, and set `status` to `"verified"`.
3. Re-render. The new version has no `_UNVERIFIED`, and the old one moves to the post folder's `_old/`.

## The image-mix sheet

`image-mix.csv` records what each post's image was, per platform, so `social:mix` can check that at least half of each platform's posts show real people.

- **The renderer writes rows for designed cards.** Re-rendering replaces them; it never adds duplicates.
- **Add rows by hand for reels and photos:** `post_date,day,platform,content_type,people_in_frame,source,notes`, with `content_type` one of `reel` / `photo` / `card` / `carousel`, `people_in_frame` `yes` / `no`, and `source` one of `real-photo` / `designed` / `library`.
- A carousel is one post. Mark it `yes` only if **slide 1** shows people.
- Friday YouTube posts don't go in the sheet.

`social:mix 2027-01` reports each Mon–Sat week ending in January, per platform, using the rolling 4 weeks ending that week. It flags anything under 50%, lists regular slots (Mon, Tue, Wed, Sat) with no row as **missing** (left out of the percentage), and notes weeks with more than one designed card. It exits non-zero when anything is under 50% or missing.

Photo consent isn't tracked here. It lives with the photo library and the `/story` post-brief rules.

## Folders

```
social-cards/
├── _assets/fonts/      Montserrat (headings) + Open Sans (body), the website's fonts, SIL OFL
├── _assets/logos/      jc-badge-cream.png (see logos/README.md in the workspace)
├── _templates/         base.css + one template.html per layout
├── image-mix.csv
└── 2027/01-jan/ …      card JSONs (committed); export/ holds PNGs (not committed)
```
