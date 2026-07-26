import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getHistory, markRead, sendMessage, type Message, type VoiceMeta } from './api.js';

export function useMessages(conversationId: string | null) {
  return useQuery<Message[]>({
    queryKey: ['messages', conversationId],
    queryFn: () => getHistory(conversationId!),
    enabled: !!conversationId,
    staleTime: Infinity, // messages are immutable; live updates arrive via WebSocket cache patches
  });
}

export function useSendMessage(conversationId: string, selfId: string, selfName: string) {
  const qc = useQueryClient();
  const key = ['messages', conversationId];

  return useMutation({
    mutationFn: ({ body, clientMsgId, files, voice }: { body: string; clientMsgId: string; files: File[]; voice?: VoiceMeta }) =>
      sendMessage(conversationId, body, clientMsgId, files, voice),

    onMutate: async ({ body, clientMsgId, files, voice }) => {
      await qc.cancelQueries({ queryKey: key });
      const optimistic: Message = {
        id: clientMsgId,
        clientMsgId,
        conversationId,
        senderId: selfId,
        senderName: selfName,
        body: body || null,
        seq: Number.MAX_SAFE_INTEGER,
        createdAt: new Date().toISOString(),
        // placeholder attachment(s) until the server returns real ids; carry voice metadata so the
        // optimistic bubble shows the waveform/duration immediately.
        attachments: files.map((f, i) => ({
          id: `tmp-${clientMsgId}-${i}`,
          originalFileName: f.name,
          mimeType: f.type,
          sizeBytes: f.size,
          durationMs: voice?.durationMs ?? null,
          waveformPeaks: voice?.waveform ?? null,
        })),
        reactions: [],
        pending: true,
      };
      qc.setQueryData<Message[]>(key, (prev) => [...(prev ?? []), optimistic]);
    },

    onSuccess: (real) => {
      qc.setQueryData<Message[]>(key, (prev) =>
        (prev ?? []).map((m) => (m.clientMsgId && m.clientMsgId === real.clientMsgId ? real : m)),
      );
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },

    onError: (_err, { clientMsgId }) => {
      qc.setQueryData<Message[]>(key, (prev) =>
        (prev ?? []).map((m) => (m.clientMsgId === clientMsgId ? { ...m, pending: false, failed: true } : m)),
      );
    },
  });
}

export function useMarkRead(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (seq: number) => markRead(conversationId, seq),
    onSuccess: () => {
      // Optimistically clear this conversation's unread badge.
      qc.setQueryData<import('../conversations/api.js').ConversationRow[]>(['conversations'], (prev) =>
        prev?.map((c) => (c.id === conversationId ? { ...c, unreadCount: 0 } : c)),
      );
    },
  });
}
