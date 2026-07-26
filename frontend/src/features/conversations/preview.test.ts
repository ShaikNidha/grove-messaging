import { describe, expect, it } from 'vitest';
import { conversationPreview, type ConversationRow } from './api.js';

const row = (over: Partial<ConversationRow> = {}): ConversationRow => ({
  id: 'c1',
  type: 'direct',
  title: 'Ada',
  otherUserId: 'u2',
  lastMessageBody: null,
  lastAttachmentMime: null,
  lastAttachmentDurationMs: null,
  lastSeq: 1,
  lastMessageAt: '2026-07-20T10:00:00.000Z',
  unreadCount: 0,
  pinnedAt: null,
  ...over,
});

describe('conversationPreview — sidebar + First Light row text', () => {
  it('prefers the message body when there is one', () => {
    expect(conversationPreview(row({ lastMessageBody: 'see you at 3' }))).toBe('see you at 3');
  });

  it('describes a voice message with its duration, without fetching audio', () => {
    // duration + audio-ish mime is the isVoice rule
    expect(conversationPreview(row({ lastAttachmentMime: 'audio/webm', lastAttachmentDurationMs: 12_000 }))).toBe(
      '🎤 Voice message · 0:12',
    );
    // a webm audio container is sniffed as video/webm — must still read as voice
    expect(conversationPreview(row({ lastAttachmentMime: 'video/webm', lastAttachmentDurationMs: 65_000 }))).toBe(
      '🎤 Voice message · 1:05',
    );
  });

  it('does NOT call it a voice message without a duration', () => {
    expect(conversationPreview(row({ lastAttachmentMime: 'audio/webm', lastAttachmentDurationMs: null }))).toBe(
      '📎 Attachment',
    );
  });

  it('labels photos and generic attachments', () => {
    expect(conversationPreview(row({ lastAttachmentMime: 'image/png' }))).toBe('🖼 Photo');
    expect(conversationPreview(row({ lastAttachmentMime: 'application/pdf' }))).toBe('📎 Attachment');
  });

  it('falls back to a calm empty string for a conversation with no messages', () => {
    expect(conversationPreview(row())).toBe('No messages yet');
  });

  it('pads seconds so 0:05 never renders as 0:5', () => {
    expect(conversationPreview(row({ lastAttachmentMime: 'audio/mp4', lastAttachmentDurationMs: 5_000 }))).toBe(
      '🎤 Voice message · 0:05',
    );
  });
});
