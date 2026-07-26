/**
 * Access token lives in memory ONLY — never localStorage / never app-readable persistence.
 * On page reload it's gone; a silent /auth/refresh (httpOnly cookie) re-bootstraps it.
 */
let accessToken: string | null = null;
const listeners = new Set<() => void>();

export const authStore = {
  get: () => accessToken,
  set(token: string | null) {
    accessToken = token;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};
