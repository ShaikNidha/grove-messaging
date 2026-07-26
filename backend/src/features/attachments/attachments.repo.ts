import { eq, inArray } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { attachments, messages } from '../../db/schema.js';

export interface AttachmentDto {
  id: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number | null;
  waveformPeaks: number[] | null;
}

export class AttachmentsRepo {
  constructor(private readonly db: Db) {}

  /** For download: resolve the attachment to its storage key + owning conversation (for the membership check). */
  async forDownload(attachmentId: string) {
    const rows = await this.db
      .select({
        storageKey: attachments.storageKey,
        mimeType: attachments.mimeType,
        originalFileName: attachments.originalFileName,
        sizeBytes: attachments.sizeBytes,
        conversationId: messages.conversationId,
      })
      .from(attachments)
      .innerJoin(messages, eq(messages.id, attachments.messageId))
      .where(eq(attachments.id, attachmentId))
      .limit(1);
    return rows[0] ?? null;
  }

  /** Batch-load attachments for a set of messages (avoids N+1 in history). */
  async forMessages(messageIds: string[]): Promise<Map<string, AttachmentDto[]>> {
    const map = new Map<string, AttachmentDto[]>();
    if (messageIds.length === 0) return map;
    const rows = await this.db
      .select({
        id: attachments.id,
        messageId: attachments.messageId,
        originalFileName: attachments.originalFileName,
        mimeType: attachments.mimeType,
        sizeBytes: attachments.sizeBytes,
        durationMs: attachments.durationMs,
        waveformPeaks: attachments.waveformPeaks,
      })
      .from(attachments)
      .where(inArray(attachments.messageId, messageIds));
    for (const r of rows) {
      const list = map.get(r.messageId) ?? [];
      list.push({
        id: r.id,
        originalFileName: r.originalFileName,
        mimeType: r.mimeType,
        sizeBytes: Number(r.sizeBytes),
        durationMs: r.durationMs ?? null,
        waveformPeaks: r.waveformPeaks ?? null,
      });
      map.set(r.messageId, list);
    }
    return map;
  }

  /** All storage keys under a conversation (for blob cleanup on delete). */
  async storageKeysForConversation(conversationId: string): Promise<string[]> {
    const rows = await this.db
      .select({ key: attachments.storageKey })
      .from(attachments)
      .innerJoin(messages, eq(messages.id, attachments.messageId))
      .where(eq(messages.conversationId, conversationId));
    return rows.map((r) => r.key);
  }
}
