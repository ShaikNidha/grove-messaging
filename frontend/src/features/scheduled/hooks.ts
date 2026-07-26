import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cancelScheduled, listScheduled, scheduleMessage, type ScheduledMessage } from './api.js';

export function useScheduled(conversationId: string | null) {
  return useQuery<ScheduledMessage[]>({
    queryKey: ['scheduled', conversationId ?? 'global'],
    queryFn: () => listScheduled(conversationId ?? undefined),
    enabled: conversationId !== undefined,
  });
}

export function useSchedule(conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ body, scheduledFor, authorTz }: { body: string; scheduledFor: string; authorTz: string }) =>
      scheduleMessage(conversationId, body, scheduledFor, authorTz),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['scheduled', conversationId] });
      qc.invalidateQueries({ queryKey: ['scheduled', 'global'] });
    },
  });
}

export function useCancelScheduled(conversationId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => cancelScheduled(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['scheduled', conversationId ?? 'global'] });
      qc.invalidateQueries({ queryKey: ['scheduled', 'global'] });
    },
  });
}
