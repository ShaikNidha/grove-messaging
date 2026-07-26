import { api } from '../../lib/api-client.js';

export interface ConversationRow {
  id: string;
  type: 'direct' | 'group' | 'broadcast';
  title: string | null;
  otherUserId: string | null;
  lastMessageBody: string | null;
  lastAttachmentMime: string | null;
  lastAttachmentDurationMs: number | null;
  lastSeq: number | null;
  lastMessageAt: string | null;
  unreadCount: number;
  pinnedAt: string | null;
}

export function setConversationPinned(id: string, pinned: boolean): Promise<void> {
  return api<void>(`/conversations/${id}/pin`, { method: pinned ? 'PUT' : 'DELETE' });
}

/** The list-row preview text: voice/attachment aware, no download needed. */
export function conversationPreview(c: ConversationRow): string {
  if (c.lastMessageBody) return c.lastMessageBody;
  const mime = c.lastAttachmentMime;
  if (mime) {
    const isVoice = c.lastAttachmentDurationMs != null && (mime.startsWith('audio/') || mime === 'video/webm');
    if (isVoice) {
      const s = Math.round((c.lastAttachmentDurationMs ?? 0) / 1000);
      return `🎤 Voice message · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    }
    if (mime.startsWith('image/')) return '🖼 Photo';
    return '📎 Attachment';
  }
  return 'No messages yet';
}

export function listConversations(): Promise<ConversationRow[]> {
  return api<{ conversations: ConversationRow[] }>('/conversations').then((r) => r.conversations);
}

export interface ConversationMeta {
  id: string;
  type: 'direct' | 'group' | 'broadcast';
  name: string | null;
  counterpartQuietUntil?: string | null;
}

export function getConversation(id: string): Promise<ConversationMeta> {
  return api<{ conversation: ConversationMeta }>(`/conversations/${id}`).then((r) => r.conversation);
}

export function createDirect(userId: string): Promise<string> {
  return api<{ conversationId: string }>('/conversations/direct', {
    method: 'POST',
    body: { userId },
  }).then((r) => r.conversationId);
}

export function createGroup(name: string, memberIds: string[]): Promise<string> {
  return api<{ conversationId: string }>('/conversations/group', {
    method: 'POST',
    body: { name, memberIds },
  }).then((r) => r.conversationId);
}

export function createBroadcast(name: string, memberIds: string[]): Promise<string> {
  return api<{ conversationId: string }>('/conversations/broadcast', {
    method: 'POST',
    body: { name, memberIds },
  }).then((r) => r.conversationId);
}
