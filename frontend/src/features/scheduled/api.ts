import { api } from '../../lib/api-client.js';

export interface ScheduledMessage {
  id: string;
  conversationId: string;
  body: string;
  scheduledFor: string;
  status: 'pending' | 'sending' | 'sent' | 'canceled' | 'skipped' | 'failed';
  createdAt: string;
}

export function scheduleMessage(
  conversationId: string,
  body: string,
  scheduledFor: string,
  authorTz: string,
): Promise<ScheduledMessage> {
  return api<{ scheduledMessage: ScheduledMessage }>(`/conversations/${conversationId}/scheduled-messages`, {
    method: 'POST',
    body: { body, scheduledFor, authorTz },
  }).then((r) => r.scheduledMessage);
}

export function listScheduled(conversationId?: string): Promise<ScheduledMessage[]> {
  const qs = conversationId ? `?conversationId=${conversationId}` : '';
  return api<{ scheduledMessages: ScheduledMessage[] }>(`/scheduled-messages${qs}`).then((r) => r.scheduledMessages);
}

export function cancelScheduled(id: string): Promise<void> {
  return api<void>(`/scheduled-messages/${id}`, { method: 'DELETE' });
}
