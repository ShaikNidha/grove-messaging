import { authStore } from '../features/auth/auth-store.js';
import { tryRefresh } from './api-client.js';

const WS_PATH = import.meta.env.VITE_WS_URL ?? '/ws';
const MARKER = 'grove';

export interface ServerEvent {
  type: 'ready' | 'new-message' | 'unread-update' | 'membership-changed' | 'reaction-changed';
  payload?: unknown;
}

interface Handlers {
  onEvent: (e: ServerEvent) => void;
  onOpen: () => void; // fired on every (re)connect — used for backfill
}

function wsUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}${WS_PATH}`;
}

/** Connect with jittered-backoff reconnect. Returns a disposer. */
export function connectRealtime(handlers: Handlers): () => void {
  let ws: WebSocket | null = null;
  let attempt = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const backoff = (): number => {
    const d = Math.min(30_000, 1000 * 2 ** attempt);
    return Math.random() * d; // full jitter
  };

  const schedule = (delay: number) => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(open, delay);
  };

  async function open() {
    if (closed) return;
    const token = authStore.get();
    if (!token) {
      // No access token yet — try a silent refresh, then retry shortly.
      await tryRefresh();
      schedule(1000);
      return;
    }

    ws = new WebSocket(wsUrl(), [MARKER, token]);

    ws.onopen = () => {
      attempt = 0;
      handlers.onOpen();
    };
    ws.onmessage = (ev) => {
      try {
        handlers.onEvent(JSON.parse(ev.data as string) as ServerEvent);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = (ev) => {
      ws = null;
      if (closed) return;
      attempt += 1;
      if (ev.code === 4401) {
        // token expired/invalid → refresh, then reconnect promptly
        tryRefresh().finally(() => schedule(300));
      } else {
        schedule(backoff());
      }
    };
    ws.onerror = () => {
      ws?.close();
    };
  }

  open();

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    ws?.close();
  };
}
