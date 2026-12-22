/**
 * A queue of photo and video uploads into the shared drive's "Incoming
 * uploads", one at a time, with progress, retry and remove.
 *
 * Same path as the story form (post-brief-upload starts each session; the
 * bytes go from the browser straight to Google). Files wait in Incoming,
 * tagged with who sent them, until the page that uploaded them files them.
 */
import { ref, computed } from 'vue';
import { apiFetch } from '@/lib/api';
import { uploadToDrive } from '@/lib/driveUpload';
import type { MediaRef } from '@/lib/postBrief';

export interface UploadItem {
  key: string;
  name: string;
  mime: string;
  size: number;
  sent: number;
  state: 'waiting' | 'uploading' | 'done' | 'failed';
  error?: string;
  ref?: MediaRef;
  preview?: string;
}

/** Starts one upload session and returns its URL. The default is a signed-in staff member's. */
export type StartUpload = (file: File) => Promise<string>;

async function staffStart(file: File): Promise<string> {
  const res = await apiFetch('/.netlify/functions/post-brief-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: file.name, mime: file.type, size: file.size }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.uploadUrl) throw new Error(data.error || 'Could not start the upload.');
  return data.uploadUrl;
}

export function useDriveUploads(max = 50, start: StartUpload = staffStart) {
  const items = ref<UploadItem[]>([]);
  const files = new Map<string, File>();
  const pending: string[] = [];
  let running = false;

  const busy = computed(() => items.value.some((i) => i.state === 'waiting' || i.state === 'uploading'));
  const refs = computed(() => items.value.filter((i) => i.state === 'done' && i.ref).map((i) => i.ref!));

  function add(list: FileList | File[] | null) {
    for (const file of Array.from(list ?? [])) {
      if (items.value.length >= max) break;
      const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      files.set(key, file);
      items.value.push({
        key, name: file.name, mime: file.type, size: file.size, sent: 0, state: 'waiting',
        preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      });
      pending.push(key);
    }
    void run();
  }

  async function run() {
    if (running) return;
    running = true;
    while (pending.length) {
      const key = pending.shift()!;
      const item = items.value.find((i) => i.key === key);
      const file = files.get(key);
      if (item && file) await upload(item, file);
    }
    running = false;
  }

  async function upload(item: UploadItem, file: File) {
    item.state = 'uploading';
    item.sent = 0;
    item.error = undefined;
    try {
      const url = await start(file);
      const done = await uploadToDrive(file, url, (sent) => { item.sent = sent; });
      item.ref = { id: done.id, name: file.name, mime: file.type };
      item.state = 'done';
    } catch (err) {
      item.state = 'failed';
      item.error = (err as Error).message || 'Upload failed.';
    }
  }

  function retry(item: UploadItem) {
    if (!files.has(item.key)) return;
    item.state = 'waiting';
    pending.push(item.key);
    void run();
  }

  function remove(item: UploadItem) {
    items.value = items.value.filter((i) => i.key !== item.key);
    const p = pending.indexOf(item.key);
    if (p >= 0) pending.splice(p, 1);
    if (item.preview) URL.revokeObjectURL(item.preview);
    files.delete(item.key);
  }

  function clear() {
    for (const i of items.value) if (i.preview) URL.revokeObjectURL(i.preview);
    items.value = [];
    pending.length = 0;
    files.clear();
  }

  return { items, busy, refs, add, retry, remove, clear };
}
