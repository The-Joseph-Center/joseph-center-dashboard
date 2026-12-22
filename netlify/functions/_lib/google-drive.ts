/**
 * An access token for the shared drive.
 *
 * Its own refresh token, GOOGLE_DRIVE_REFRESH_TOKEN, granted with
 * `node scripts/google-oauth.mjs --drive` — deliberately separate from the
 * Sheets and calendar token, so granting Drive could never disturb those, and
 * holding only `drive.file`: the app sees and changes nothing but the files
 * it created itself. The same OAuth client as the Sheets token, because the
 * organization blocks service account keys (see google-sheets.ts).
 *
 * The token belongs to whoever ran the consent. If they lose access to the
 * shared drive, uploads stop — rerun the consent as someone who has it.
 */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Tokens last an hour; a warm function reuses one rather than asking again. */
let cached: { token: string; expiresAt: number } | null = null;

export const driveConfigured = () =>
  Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET && process.env.GOOGLE_DRIVE_REFRESH_TOKEN);

export async function driveAccessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  if (!driveConfigured()) throw new Error('Drive is not set up: GOOGLE_DRIVE_REFRESH_TOKEN is missing.');

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!,
      client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
      refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN!,
    }),
  });
  const data = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) {
    // invalid_grant: the grant was revoked, or its owner lost access. Rerun the consent.
    throw new Error(`Drive sign-in failed (${data.error ?? res.status}). Rerun: node scripts/google-oauth.mjs --drive`);
  }
  cached = { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000 };
  return data.access_token;
}
