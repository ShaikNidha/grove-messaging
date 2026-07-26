import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createBroadcast,
  createDirect,
  createGroup,
  getConversation,
  listConversations,
  type ConversationMeta,
  type ConversationRow,
} from './api.js';

export function useConversations() {
  return useQuery<ConversationRow[]>({
    queryKey: ['conversations'],
    queryFn: listConversations,
  });
}

export function useConversation(id: string | null) {
  return useQuery<ConversationMeta>({
    queryKey: ['conversation', id],
    queryFn: () => getConversation(id!),
    enabled: !!id,
  });
}

export function useCreateDirect() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => createDirect(userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
  });
}

export function useCreateChannel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { kind: 'group' | 'broadcast'; name: string; memberIds: string[] }) =>
      input.kind === 'group' ? createGroup(input.name, input.memberIds) : createBroadcast(input.name, input.memberIds),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['conversations'] }),
  });
}
