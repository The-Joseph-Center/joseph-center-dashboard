/**
 * The dashboard's own origins. A Drive upload session must be started with
 * the page's Origin (see postBriefDrive.ts startUpload), and only these are
 * accepted, so the upload functions cannot be used to start uploads for
 * another site.
 */
export function allowedOrigins(): Set<string> {
  const list = ['https://dashboard.josephcentergj.com', process.env.URL, process.env.DEPLOY_PRIME_URL, process.env.DEPLOY_URL];
  if (process.env.NETLIFY_DEV === 'true') list.push('http://localhost:8888');
  return new Set(list.filter(Boolean).map((u) => u!.replace(/\/$/, '')));
}

/** The request's Origin if it is one of ours, else null. */
export function ourOrigin(headers: Record<string, string | undefined>): string | null {
  const origin = (headers.origin || headers.Origin || '').replace(/\/$/, '');
  return allowedOrigins().has(origin) ? origin : null;
}
