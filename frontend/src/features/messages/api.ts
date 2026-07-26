import { api } from '../../lib/api-client.js';

export interface Attachment {
  id: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs?: number | null;
  waveformPeaks?: number[] | null;
}

/** Mirrors the backend isVoice rule: audio-ish MIME + a duration. */
export function isVoiceAttachment(a: Attachment): boolean {
  if (a.durationMs == null) return false;
  return a.mimeType.startsWith('audio/') || a.mimeType === 'video/webm';
}

/** The curated six — order is fixed forever, never frequency-sorted. */
export const REACTION_KEYS = ['up', 'check', 'eyes', 'thanks', 'celebrate', 'question'] as const;
export type ReactionKey = (typeof REACTION_KEYS)[number];
export const REACTION_GLYPH: Record<ReactionKey, string> = {
  up: '👍',
  check: '✅',
  eyes: '👀',
  thanks: '🙏',
  celebrate: '🎉',
  question: '❓',
};
/** Screen readers must never hear "thumbs up sign, three". */
export const REACTION_NAME: Record<ReactionKey, string> = {
  up: 'Acknowledged',
  check: 'Agreed',
  eyes: 'Looking',
  thanks: 'Thanks',
  celebrate: 'Celebrating',
  question: 'Question',
};

export interface Reaction {
  key: ReactionKey;
  emoji: string;
  count: number;
  reactedByMe: boolean;
  reactedBy: string[];
}

export function react(conversationId: string, messageId: string, key: ReactionKey): Promise<void> {
  return api<void>(`/conversations/${conversationId}/messages/${messageId}/reactions`, {
    method: 'PUT',
    body: { key },
  });
}

export function unreact(conversationId: string, messageId: string): Promise<void> {
  return api<void>(`/conversations/${conversationId}/messages/${messageId}/reactions`, { method: 'DELETE' });
}

export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  body: string | null;
  seq: number;
  createdAt: string;
  attachments: Attachment[];
  reactions: Reaction[];
  clientMsgId?: string;
  // client-only states for optimistic rendering
  pending?: boolean;
  failed?: boolean;
}

export function getHistory(conversationId: string, beforeSeq?: number, limit = 30): Promise<Message[]> {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (beforeSeq !== undefined) qs.set('before_seq', String(beforeSeq));
  return api<{ messages: Message[] }>(`/conversations/${conversationId}/messages?${qs}`).then((r) => r.messages);
}

export function getBackfill(conversationId: string, afterSeq: number): Promise<Message[]> {
  return api<{ messages: Message[] }>(
    `/conversations/${conversationId}/messages/backfill?after_seq=${afterSeq}`,
  ).then((r) => r.messages);
}

export interface VoiceMeta {
  durationMs: number;
  waveform: number[];
}

export function sendMessage(
  conversationId: string,
  body: string,
  clientMsgId: string,
  files: File[] = [],
  voice?: VoiceMeta,
): Promise<Message> {
  const form = new FormData();
  if (body) form.append('body', body);
  form.append('clientMsgId', clientMsgId);
  for (const f of files) form.append('files', f);
  if (voice) {
    form.append('durationMs', String(voice.durationMs));
    form.append('waveform', JSON.stringify(voice.waveform));
  }
  return api<{ message: Message }>(`/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: form,
  }).then((r) => r.message);
}

export function markRead(conversationId: string, seq: number): Promise<void> {
  return api<void>(`/conversations/${conversationId}/messages/read`, {
    method: 'POST',
    body: { seq },
  });
}
