import { authStore } from '../auth/auth-store.js';

const BASE = import.meta.env.VITE_API_URL ?? '/api/v1';
const MAX = 60;

// Small LRU of blob object-URLs so scrolling back doesn't re-download auth-gated attachments.
const cache = new Map<string, string>();
const inflight = new Map<string, Promise<string>>();

/** Fetch an auth-gated attachment into a blob object-URL (cached). */
export function attachmentUrl(id: string): Promise<string> {
  const hit = cache.get(id);
  if (hit) {
    cache.delete(id);
    cache.set(id, hit); // bump recency
    return Promise.resolve(hit);
  }
  const existing = inflight.get(id);
  if (existing) return existing;

  const p = fetch(`${BASE}/attachments/${id}`, {
    headers: { authorization: `Bearer ${authStore.get() ?? ''}` },
    credentials: 'include',
  })
    .then((res) => {
      if (!res.ok) throw new Error(`attachment ${res.status}`);
      return res.blob();
    })
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      cache.set(id, url);
      if (cache.size > MAX) {
        const oldest = cache.keys().next().value as string | undefined;
        if (oldest) {
          URL.revokeObjectURL(cache.get(oldest)!);
          cache.delete(oldest);
        }
      }
      return url;
    })
    .finally(() => inflight.delete(id));

  inflight.set(id, p);
  return p;
}
