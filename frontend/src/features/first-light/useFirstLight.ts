import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { PublicUser } from '../auth/api.js';
import { useConversations } from '../conversations/hooks.js';
import { getQuietHours, type QuietHours } from '../quiet-hours/api.js';
import { isMorningArrival, morningEpochKey } from './morning.js';

const MIN_CONVERSATIONS = 2;
const MIN_MESSAGES = 3;
const keyFor = (userId: string) => `grove.firstlight.lastShown:${userId}`;

/**
 * First Light trigger state machine. Auto-presents at most once per morning epoch, gated so a
 * reload never re-shows it and WebSocket traffic never launches it. Reopen() is the ungated
 * on-demand path. Pure cache reader — no extra fetch.
 */
export function useFirstLight(me: PublicUser) {
  const { data: conversations = [], isSuccess } = useConversations();
  const { data: quiet } = useQuery<QuietHours>({ queryKey: ['quiet-hours'], queryFn: getQuietHours });
  const [open, setOpen] = useState(false);
  const evaluated = useRef(false);
  const manualThisSession = useRef(false);

  const unreadConvos = conversations.filter((c) => c.unreadCount > 0);
  const totalUnread = unreadConvos.reduce((n, c) => n + c.unreadCount, 0);

  useEffect(() => {
    if (evaluated.current || !isSuccess) return;
    evaluated.current = true; // latch: evaluate exactly once per session, on first settled load

    if (manualThisSession.current) return;
    if (!isMorningArrival(quiet)) return;
    const overThreshold = unreadConvos.length >= MIN_CONVERSATIONS || totalUnread >= MIN_MESSAGES;
    if (!overThreshold) return;

    const epoch = morningEpochKey(quiet);
    let lastShown: string | null = null;
    try {
      lastShown = localStorage.getItem(keyFor(me.id));
    } catch {
      /* storage unavailable — treat as never shown */
    }
    if (lastShown === epoch) return; // already shown this morning → silent on reload

    setOpen(true);
    try {
      localStorage.setItem(keyFor(me.id), epoch);
    } catch {
      /* ignore */
    }
  }, [isSuccess, me.id, quiet, unreadConvos.length, totalUnread]);

  function dismiss() {
    // Mark this epoch shown even if it auto-opened and was closed quickly.
    try {
      localStorage.setItem(keyFor(me.id), morningEpochKey(quiet));
    } catch {
      /* ignore */
    }
    setOpen(false);
  }

  function reopen() {
    manualThisSession.current = true;
    setOpen(true);
  }

  return { open, dismiss, reopen, totalUnread, unreadCount: unreadConvos.length };
}
