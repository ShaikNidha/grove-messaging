import { useMutation, useQueryClient } from '@tanstack/react-query';
import { markRead } from '../messages/api.js';
import type { ConversationRow } from '../conversations/api.js';

/** Mark every unread conversation read (to its last seq), optimistically retracting the gold thread. */
export function useMarkAllRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (rows: ConversationRow[]) => {
      await Promise.allSettled(
        rows.filter((c) => c.unreadCount > 0 && c.lastSeq != null).map((c) => markRead(c.id, c.lastSeq!)),
      );
    },
    onMutate: () => {
      qc.setQueryData<ConversationRow[]>(['conversations'], (prev) =>
        prev?.map((c) => (c.unreadCount > 0 ? { ...c, unreadCount: 0 } : c)),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
  });
}
