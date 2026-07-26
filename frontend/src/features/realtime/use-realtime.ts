import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { connectRealtime, type ServerEvent } from '../../lib/ws.js';
import type { ConversationRow } from '../conversations/api.js';
import { getBackfill, type Message } from '../messages/api.js';
import { mergeMany, mergeMessage } from '../messages/merge.js';
import { activeConversation } from './active-conversation.js';

interface NewMessagePayload {
  conversationId: string;
  message: Message;
}

/** Connects the WebSocket and routes events into the TanStack cache (no refetch on live events). */
export function useRealtime(selfId: string | null): void {
  const qc = useQueryClient();

  useEffect(() => {
    if (!selfId) return;

    const onNewMessage = ({ conversationId, message }: NewMessagePayload) => {
      // 1. Patch the open conversation's history (append + dedupe/reconcile).
      const key = ['messages', conversationId];
      if (qc.getQueryData<Message[]>(key)) {
        qc.setQueryData<Message[]>(key, (prev) => mergeMessage(prev ?? [], message));
      }
      // 2. Always patch the conversation list: preview + recency + unread.
      qc.setQueryData<ConversationRow[]>(['conversations'], (prev) => {
        if (!prev) return prev;
        const isOwn = message.senderId === selfId;
        const isViewing = activeConversation.get() === conversationId;
        const next = prev.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                lastMessageBody: message.body,
                lastSeq: message.seq,
                lastMessageAt: message.createdAt,
                unreadCount: isOwn || isViewing ? c.unreadCount : c.unreadCount + 1,
              }
            : c,
        );
        // resort by recency (lastSeq desc, nulls last)
        return next.sort((a, b) => (b.lastSeq ?? -1) - (a.lastSeq ?? -1));
      });
    };

    const onOpen = () => {
      // Reconnect backfill: for every cached conversation, fetch seq > our highest and merge.
      const caches = qc.getQueryCache().findAll({ queryKey: ['messages'] });
      for (const entry of caches) {
        const convId = entry.queryKey[1] as string | undefined;
        const data = entry.state.data as Message[] | undefined;
        if (!convId || !data || data.length === 0) continue;
        const maxSeq = data.reduce((mx, m) => (m.pending ? mx : Math.max(mx, m.seq)), 0);
        getBackfill(convId, maxSeq)
          .then((msgs) => {
            if (msgs.length) qc.setQueryData<Message[]>(['messages', convId], (prev) => mergeMany(prev ?? [], msgs));
          })
          .catch(() => {});
      }
      // Unread/preview for conversations that were never open can drift while offline.
      qc.invalidateQueries({ queryKey: ['conversations'] });
    };

    const dispose = connectRealtime({
      onOpen,
      onEvent: (e: ServerEvent) => {
        if (e.type === 'new-message') onNewMessage(e.payload as NewMessagePayload);
        else if (e.type === 'reaction-changed') {
          // Absolute count (the frame is self-healing over a lossy socket); actorId lets each
          // client derive its own reactedByMe, since no viewer field can be in a fan-out frame.
          const p = e.payload as {
            conversationId: string;
            messageId: string;
            key: import('../messages/api.js').ReactionKey;
            action: 'added' | 'removed';
            actorId: string;
            count: number;
          };
          const key = ['messages', p.conversationId];
          if (!qc.getQueryData<Message[]>(key)) return;
          qc.setQueryData<Message[]>(key, (list) =>
            (list ?? []).map((m) => {
              if (m.id !== p.messageId) return m;
              const others = m.reactions.filter((r) => r.key !== p.key);
              const existing = m.reactions.find((r) => r.key === p.key);
              const isMine = p.actorId === selfId;
              if (p.count <= 0) return { ...m, reactions: others };
              const reactedByMe = isMine ? p.action === 'added' : (existing?.reactedByMe ?? false);
              return {
                ...m,
                reactions: [
                  ...others,
                  {
                    key: p.key,
                    emoji: existing?.emoji ?? '',
                    count: p.count,
                    reactedByMe,
                    reactedBy: existing?.reactedBy ?? [],
                  },
                ],
              };
            }),
          );
        }
        else if (e.type === 'unread-update') {
          const { conversationId, unread } = e.payload as { conversationId: string; unread: number };
          qc.setQueryData<ConversationRow[]>(['conversations'], (prev) =>
            prev?.map((c) => (c.id === conversationId ? { ...c, unreadCount: unread } : c)),
          );
        } else if (e.type === 'membership-changed') {
          // Added to / removed from a channel, or it was renamed/deleted: resync the list.
          qc.invalidateQueries({ queryKey: ['conversations'] });
        }
      },
    });
    return dispose;
  }, [selfId, qc]);
}
