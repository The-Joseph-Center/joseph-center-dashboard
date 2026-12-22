/**
 * Sends one file from the browser straight to the shared drive.
 *
 * The dashboard's function starts a resumable upload session and returns its
 * URL; this sends the bytes to Google in 8 MB pieces. Proven in Edge and
 * Safari on 2026-12-22: after each piece Google says how much it has (the
 * Range header, readable because the session was started with our Origin),
 * so a phone that drops off Wi-Fi mid-video resumes where it stopped instead
 * of starting again.
 *
 * XMLHttpRequest rather than fetch, because only XHR reports upload progress.
 */

/** Google wants pieces in multiples of 256 KB. */
const CHUNK = 8 * 1024 * 1024;
const RETRIES = 5;

export interface Uploaded {
  id: string;
}

interface Reply { status: number; range: string | null; body: string }

function put(url: string, body: Blob | null, contentRange: string, onProgress?: (loaded: number) => void): Promise<Reply> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Range', contentRange);
    if (onProgress) x.upload.onprogress = (e) => onProgress(e.loaded);
    x.onload = () => resolve({ status: x.status, range: x.getResponseHeader('Range'), body: x.responseText });
    // Status 0: the connection dropped (or, if the session had no Origin, CORS).
    x.onerror = () => resolve({ status: 0, range: null, body: '' });
    x.send(body);
  });
}

/** "bytes=0-8388607" → 8388608, the next byte Google wants. */
function nextByte(range: string | null): number {
  const m = /bytes=0-(\d+)/.exec(range ?? '');
  return m ? Number(m[1]) + 1 : 0;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function uploadToDrive(
  file: File,
  sessionUrl: string,
  onProgress: (sent: number, total: number) => void,
): Promise<Uploaded> {
  const total = file.size;
  let offset = 0;
  let failures = 0;

  while (true) {
    const end = Math.min(offset + CHUNK, total);
    const r = await put(sessionUrl, file.slice(offset, end), `bytes ${offset}-${end - 1}/${total}`,
      (loaded) => onProgress(Math.min(offset + loaded, total), total));

    if (r.status === 200 || r.status === 201) {
      onProgress(total, total);
      const json = JSON.parse(r.body || '{}') as { id?: string };
      if (!json.id) throw new Error('The upload finished but Drive did not say where it went.');
      return { id: json.id };
    }
    if (r.status === 308) {
      offset = nextByte(r.range);
      failures = 0;
      continue;
    }
    if (r.status === 404 || r.status === 410) {
      throw new Error('The upload expired. Remove the file and add it again.');
    }

    // Dropped or a server error: ask how much arrived, then carry on from there.
    if (++failures > RETRIES) throw new Error('The connection kept dropping. Try again on Wi-Fi.');
    await wait(1000 * 2 ** (failures - 1));
    const status = await put(sessionUrl, null, `bytes */${total}`);
    if (status.status === 200 || status.status === 201) {
      const json = JSON.parse(status.body || '{}') as { id?: string };
      if (json.id) { onProgress(total, total); return { id: json.id }; }
    }
    if (status.status === 308) offset = nextByte(status.range);
  }
}
