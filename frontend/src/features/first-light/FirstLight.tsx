import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import type { PublicUser } from '../auth/api.js';
import { conversationPreview, type ConversationRow } from '../conversations/api.js';
import { useConversations } from '../conversations/hooks.js';
import { getQuietHours, type QuietHours } from '../quiet-hours/api.js';
import { greeting, waitedLine } from './greeting.js';
import { useMarkAllRead } from './useMarkAllRead.js';

const MAX_ROWS = 10;

function initials(name: string | null): string {
  if (!name) return '?';
  const p = name.trim().split(/\s+/);
  return ((p[0]?.[0] ?? '') + (p[1]?.[0] ?? '')).toUpperCase() || '?';
}
function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `hsl(${60 + (h % 30)} 22% 42%)`;
}
function waitedSince(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const t = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(d);
  return `since ${t}`;
}

/** The First Light letter — a calm, composed arrival of everything that waited. */
export function FirstLight({
  me,
  onOpen,
  onClose,
}: {
  me: PublicUser;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const { data: conversations = [] } = useConversations();
  const { data: quiet } = useQuery<QuietHours>({ queryKey: ['quiet-hours'], queryFn: getQuietHours });
  const markAll = useMarkAllRead();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const unread = conversations
    .filter((c) => c.unreadCount > 0)
    .sort((a, b) => (b.lastSeq ?? 0) - (a.lastSeq ?? 0));
  const total = unread.reduce((n, c) => n + c.unreadCount, 0);
  const announcements = unread.filter((c) => c.type === 'broadcast');
  const chats = unread.filter((c) => c.type !== 'broadcast');
  const shownChats = chats.slice(0, MAX_ROWS);
  const hidden = chats.length - shownChats.length;

  const jump = (id: string) => {
    onOpen(id);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center px-4"
      style={{ background: 'rgba(35,43,22,.55)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="first-light-greeting"
    >
      <div
        className="first-light-rise w-full max-w-lg bg-surface-raised rounded-lg shadow-e2 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="sr-only">
          First light. {waitedLine(total, unread.length)}
        </span>
        <div className="h-[3px] bg-gradient-to-r from-olive-600 to-olive-700" />
        <div className="px-1"><div className="first-light-horizon mx-6 my-0" /></div>

        <div className="p-6">
          <h2 id="first-light-greeting" className="font-display text-2xl">
            {greeting(me.name, quiet)}
          </h2>
          <p className="text-sm text-text-secondary mt-1 mb-5">{waitedLine(total, unread.length)}</p>

          {unread.length === 0 ? (
            <div className="py-8 text-center">
              <div className="font-display text-xl">You’re all caught up.</div>
              <div className="text-text-muted text-sm mt-1">Enjoy the quiet.</div>
            </div>
          ) : (
            <div className="max-h-[60vh] overflow-auto -mx-2">
              {announcements.length > 0 && (
                <>
                  <div className="px-2 text-[11px] font-semibold tracking-[.14em] text-text-muted uppercase mt-1 mb-1">
                    From the grove
                  </div>
                  {announcements.map((c) => (
                    <Announcement key={c.id} c={c} onClick={() => jump(c.id)} />
                  ))}
                </>
              )}
              {shownChats.length > 0 && (
                <>
                  <div className="px-2 text-[11px] font-semibold tracking-[.14em] text-text-muted uppercase mt-3 mb-1">
                    Conversations
                  </div>
                  {shownChats.map((c) => (
                    <Row key={c.id} c={c} onClick={() => jump(c.id)} />
                  ))}
                  {hidden > 0 && (
                    <button
                      className="w-full text-left px-2 py-2 text-sm text-text-muted hover:bg-olive-50 rounded"
                      onClick={onClose}
                    >
                      +{hidden} more {hidden === 1 ? 'conversation' : 'conversations'} in the sidebar →
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex items-center justify-between mt-5 pt-4 border-t border-border">
            {unread.length > 0 ? (
              <button
                className="text-sm text-text-secondary hover:text-text-primary"
                onClick={() => markAll.mutate(unread)}
                disabled={markAll.isPending}
              >
                Mark all as read
              </button>
            ) : (
              <span />
            )}
            <button
              ref={closeRef}
              className="rounded-md border border-border-strong px-4 py-2 text-sm text-text-secondary hover:bg-olive-50"
              onClick={onClose}
            >
              {unread.length === 0 ? 'Close' : 'Start reading →'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ c, onClick }: { c: ConversationRow; onClick: () => void }) {
  return (
    <button
      className="w-full grid grid-cols-[36px_1fr_auto] gap-2.5 items-center text-left px-2 py-2 rounded-md hover:bg-olive-50"
      onClick={onClick}
      aria-label={`${c.title ?? 'Conversation'}, ${c.unreadCount} new, ${conversationPreview(c)}, waited ${waitedSince(c.lastMessageAt)}`}
    >
      <span
        className="w-9 h-9 rounded-full grid place-items-center text-sm font-semibold text-cream-50"
        style={{ background: avatarColor(c.otherUserId ?? c.id) }}
      >
        {c.type === 'direct' ? initials(c.title) : '#'}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-text-primary">{c.title ?? 'Conversation'}</span>
        <span className="block truncate text-xs text-text-muted">{conversationPreview(c)}</span>
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gold-600 text-olive-950 text-xs font-bold grid place-items-center font-mono">
          {c.unreadCount}
        </span>
        <span className="text-[10px] text-text-muted font-mono whitespace-nowrap">{waitedSince(c.lastMessageAt)}</span>
      </span>
    </button>
  );
}

function Announcement({ c, onClick }: { c: ConversationRow; onClick: () => void }) {
  return (
    <button
      className="w-full text-left rounded-md overflow-hidden border border-border-strong bg-surface hover:bg-cream-100 mb-1"
      onClick={onClick}
    >
      <div className="h-[3px] bg-gradient-to-r from-olive-600 to-olive-700" />
      <div className="px-3 py-2 flex items-center gap-2.5">
        <span className="w-6 h-6 rounded-full grid place-items-center bg-gradient-to-b from-gold-400 to-gold-600 text-olive-950 text-xs shrink-0">
          📣
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-sm truncate">{c.title ?? 'Announcement'}</span>
          <span className="block truncate text-xs text-text-muted">{conversationPreview(c)}</span>
        </span>
        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-gold-600 text-olive-950 text-xs font-bold grid place-items-center font-mono">
          {c.unreadCount}
        </span>
      </div>
    </button>
  );
}
