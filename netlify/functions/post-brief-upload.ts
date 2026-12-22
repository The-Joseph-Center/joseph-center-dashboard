import { requireCapability, denial } from './_lib/verify-okta';
import { JSON_HEADERS } from './_lib/http';
import { driveAccessToken, driveConfigured } from './_lib/google-drive';
import { ensureTree, startUpload } from '../../src/lib/postBriefDrive';

/**
 * Starts one photo or video upload for a post brief.
 *
 * The browser never holds the Drive credential. This starts a resumable
 * upload session in the shared drive's "Incoming uploads" folder and returns
 * only its URL, which can upload that one file and nothing else. The bytes
 * then go from the phone straight to Google — no size limit from Netlify's
 * payload cap or ten-second clock, which is what makes video possible.
 *
 * The session is started with the caller's Origin, which Google needs in
 * order to let the browser read its replies. Only our own origins are
 * accepted, so this cannot be used to start uploads for another site.
 *
 * Files sit in Incoming, tagged with who sent them, until the brief is sent;
 * then post-briefs moves and renames them.
 */

const MAX_BYTES = 2 * 1024 ** 3; // 2 GB — a long 4K phone video
const MEDIA_EXT = /\.(jpe?g|png|heic|heif|webp|gif|mov|mp4|m4v|webm|3gp)$/i;

function allowedOrigins(): Set<string> {
  const list = ['https://dashboard.josephcentergj.com', process.env.URL, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL];
  if (process.env.NETLIFY_DEV === 'true') list.push('http://localhost:8888');
  return new Set(list.filter(Boolean).map((u) => u!.replace(/\/$/, '')));
}

function reply(statusCode: number, body: unknown) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

export async function handler(event: {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
}) {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });

  const auth = await requireCapability(event.headers, 'postBrief');
  if (!auth.ok) return denial(auth);
  if (!auth.email) return reply(403, { error: 'Your sign-in carries no email address.' });

  const origin = (event.headers.origin || event.headers.Origin || '').replace(/\/$/, '');
  if (!allowedOrigins().has(origin)) return reply(403, { error: 'Uploads can only be started from the dashboard.' });

  if (!driveConfigured()) {
    return reply(503, { error: 'Photo uploads are not set up yet. Send the brief without them and mention you have photos.' });
  }

  let body: { name?: unknown; mime?: unknown; size?: unknown };
  try { body = JSON.parse(event.body || '{}'); } catch { return reply(400, { error: 'Bad request' }); }

  const name = typeof body.name === 'string' ? body.name.slice(0, 200) : '';
  const mime = typeof body.mime === 'string' ? body.mime.slice(0, 100) : '';
  const size = typeof body.size === 'number' && Number.isInteger(body.size) ? body.size : -1;

  if (size <= 0 || size > MAX_BYTES) return reply(400, { error: 'That file is empty or larger than 2 GB.' });
  // Phones do not always report a type for HEIC and MOV, so the name decides then.
  const isMedia = /^(image|video)\//.test(mime) || (!mime && MEDIA_EXT.test(name));
  if (!isMedia) return reply(400, { error: 'Only photos and videos, please.' });

  try {
    const token = await driveAccessToken();
    const tree = await ensureTree(token);
    const uploadUrl = await startUpload(token, {
      incoming: tree.incoming, origin, name: name || 'upload', mime, size, uploadedBy: auth.email,
    });
    return reply(200, { uploadUrl });
  } catch (err) {
    console.error('post-brief-upload:', err);
    return reply(502, { error: 'Could not reach the shared drive. Try again in a moment.' });
  }
}
