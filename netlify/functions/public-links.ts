import { publishedLinks, SITE_ORIGIN } from '../../src/lib/socialStandards';

/**
 * The approved link list, published for josephcentergj.com/links.
 *
 * ─── Why this endpoint exists at all ──────────────────────────────────────
 *
 * Instagram does not make links in a caption clickable, and the profile allows
 * a handful at most. So the bio points at one stable page — /links on the
 * public site — and that page lists the real destinations. The alternative was
 * editing the Instagram bio every time a campaign changed, which is how the
 * `f.mtr.cool` link ended up outliving its campaign.
 *
 * The list itself is `APPROVED_LINKS` in src/lib/socialStandards.ts, which is
 * also what the dashboard cheat sheet and the caption linter read. The public
 * site is a separate repository, so the only two ways for it to show the same
 * list are to fetch it or to keep a second copy. A second copy is the failure
 * this module was built to prevent — brand guide v1.0 went stale in eleven
 * months precisely because nothing made the copy and the source disagree out
 * loud. So: fetch.
 *
 * ─── The three things this handler is careful about ───────────────────────
 *
 * 1. **No auth.** Every URL in the body is a page we are actively asking the
 *    public to visit. There is nothing here to protect, and a login wall on
 *    the data behind a public page is just an outage waiting for its turn.
 *
 * 2. **Internal fields do not ship.** `publishedLinks` rebuilds each entry
 *    field by field rather than spreading it, so staff notes — which mention
 *    slugs and a redirect we would rather nobody leaned on — cannot leak by
 *    somebody adding a field upstream.
 *
 * 3. **It is cached, unlike every other function here.** `_lib/http`'s
 *    JSON_HEADERS sends `no-store` because those responses are somebody's
 *    donor report. This one is public and identical for every caller, so it
 *    deliberately does not import that, and says so here as required.
 */

/** Five minutes at the edge. Long enough to absorb a post going out, short
 *  enough that a corrected link is live the same morning. */
const CACHE = 'public, max-age=300, s-maxage=300, stale-while-revalidate=86400';

const HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': CACHE,
  // The public site is a different origin (josephcentergj.com) from the one
  // that serves this (dashboard.josephcentergj.com), so the browser needs this
  // to let the page read the body. `*` rather than the site origin because the
  // body is public either way, and pinning it would break the Netlify deploy
  // previews the frontend is reviewed on.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

export async function handler(event: { httpMethod: string }) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: HEADERS, body: '' };
  }
  if (event.httpMethod !== 'GET') {
    return {
      statusCode: 405,
      headers: HEADERS,
      body: JSON.stringify({ error: 'GET only' }),
    };
  }

  return {
    statusCode: 200,
    headers: HEADERS,
    body: JSON.stringify({
      origin: SITE_ORIGIN,
      // So the page can say when the list was last published, and so a stale
      // cache is visible rather than silent.
      generatedAt: new Date().toISOString(),
      groups: publishedLinks(),
    }),
  };
}
