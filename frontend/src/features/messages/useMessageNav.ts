import { useCallback, useRef } from 'react';

/**
 * P3 — roving-tabindex navigation for the message list.
 *
 * The list is ONE tab stop (not one per message). Arrow keys move focus between
 * messages, which is the prerequisite for reaching a message's hover actions by
 * keyboard. Messages carry role="article" tabIndex={-1} data-msg-id.
 */
export function useMessageNav() {
  const listRef = useRef<HTMLDivElement>(null);

  const items = useCallback((): HTMLElement[] => {
    const root = listRef.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLElement>('[data-msg-id]'));
  }, []);

  const focusIndex = useCallback(
    (i: number) => {
      const list = items();
      if (list.length === 0) return;
      const clamped = Math.max(0, Math.min(list.length - 1, i));
      list[clamped]?.focus({ preventScroll: false });
    },
    [items],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Never hijack typing.
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;

      const list = items();
      if (list.length === 0) return;
      const current = list.findIndex((el) => el === document.activeElement || el.contains(document.activeElement));

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          focusIndex(current < 0 ? 0 : current + 1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          focusIndex(current < 0 ? list.length - 1 : current - 1);
          break;
        case 'Home':
          e.preventDefault();
          focusIndex(0);
          break;
        case 'End':
          e.preventDefault();
          focusIndex(list.length - 1);
          break;
        default:
          break;
      }
    },
    [items, focusIndex],
  );

  /** Scroll to + focus a specific message (used by jump-to-pinned later). */
  const focusMessage = useCallback(
    (messageId: string, opts?: { smooth?: boolean }) => {
      const el = listRef.current?.querySelector<HTMLElement>(`[data-msg-id="${messageId}"]`);
      if (!el) return false;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: !reduce && opts?.smooth ? 'smooth' : 'auto' });
      el.focus({ preventScroll: true });
      return true;
    },
    [],
  );

  return { listRef, onKeyDown, focusMessage };
}
