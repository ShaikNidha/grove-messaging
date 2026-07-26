import { and, asc, desc, eq, gt, lt, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { attachments, messages, users } from '../../db/schema.js';
import { AttachmentsRepo, type AttachmentDto } from '../attachments/attachments.repo.js';
import { ReactionsRepo, type ReactionDto } from '../reactions/reactions.repo.js';

export interface StoredAttachment {
  storageKey: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes: number;
  durationMs?: number | null;
  waveformPeaks?: number[] | null;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  body: string | null;
  seq: number;
  createdAt: string;
  attachments: AttachmentDto[];
  reactions: ReactionDto[];
}

export class MessagesRepo {
  private readonly attachmentsRepo: AttachmentsRepo;
  private readonly reactionsRepo: ReactionsRepo;
  constructor(private readonly db: Db) {
    this.attachmentsRepo = new AttachmentsRepo(db);
    this.reactionsRepo = new ReactionsRepo(db);
  }

  /**
   * Insert a message (+ any pre-stored attachments) under a per-conversation advisory lock
   * so committed-seq order matches visibility order (closes the backfill loss race).
   */
  async insert(
    conversationId: string,
    senderId: string,
    body: string | null,
    files: StoredAttachment[] = [],
    scheduledMessageId?: string,
  ): Promise<MessageDto> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${conversationId}::text, 0))`);
      const inserted = await tx
        .insert(messages)
        .values({ conversationId, senderId, body, scheduledMessageId: scheduledMessageId ?? null })
        .returning({
          id: messages.id,
          conversationId: messages.conversationId,
          senderId: messages.senderId,
          body: messages.body,
          seq: messages.seq,
          createdAt: messages.createdAt,
        });
      const row = inserted[0]!;

      let atts: AttachmentDto[] = [];
      if (files.length > 0) {
        const attRows = await tx
          .insert(attachments)
          .values(
            files.map((f) => ({
              messageId: row.id,
              storageKey: f.storageKey,
              originalFileName: f.originalFileName,
              mimeType: f.mimeType,
              sizeBytes: f.sizeBytes,
              durationMs: f.durationMs ?? null,
              waveformPeaks: f.waveformPeaks ?? null,
            })),
          )
          .returning({
            id: attachments.id,
            originalFileName: attachments.originalFileName,
            mimeType: attachments.mimeType,
            sizeBytes: attachments.sizeBytes,
            durationMs: attachments.durationMs,
            waveformPeaks: attachments.waveformPeaks,
          });
        atts = attRows.map((a) => ({
          id: a.id,
          originalFileName: a.originalFileName,
          mimeType: a.mimeType,
          sizeBytes: Number(a.sizeBytes),
          durationMs: a.durationMs ?? null,
          waveformPeaks: a.waveformPeaks ?? null,
        }));
      }

      const senderRows = await tx.select({ name: users.name }).from(users).where(eq(users.id, senderId)).limit(1);
      return {
        id: row.id,
        conversationId: row.conversationId,
        senderId: row.senderId,
        senderName: senderRows[0]?.name ?? '',
        body: row.body,
        seq: Number(row.seq),
        createdAt: (row.createdAt as unknown as Date).toISOString(),
        attachments: atts,
        reactions: [], // a brand-new message provably has none — no query needed
      };
    });
  }

  private select() {
    return this.db
      .select({
        id: messages.id,
        conversationId: messages.conversationId,
        senderId: messages.senderId,
        senderName: users.name,
        body: messages.body,
        seq: messages.seq,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(users, eq(users.id, messages.senderId));
  }

  private async normalize(
    rows: Awaited<ReturnType<ReturnType<MessagesRepo['select']>['execute']>>,
    viewerId: string,
  ): Promise<MessageDto[]> {
    const ids = rows.map((r) => r.id);
    // Independent loaders — run in parallel, not serially (each adds latency otherwise).
    const [attMap, rxMap] = await Promise.all([
      this.attachmentsRepo.forMessages(ids),
      this.reactionsRepo.forMessages(ids, viewerId),
    ]);
    return rows.map((r) => ({
      id: r.id,
      conversationId: r.conversationId,
      senderId: r.senderId,
      senderName: r.senderName,
      body: r.body,
      seq: Number(r.seq),
      createdAt: (r.createdAt as unknown as Date).toISOString(),
      attachments: attMap.get(r.id) ?? [],
      reactions: rxMap.get(r.id) ?? [],
    }));
  }

  /** Newest-first page; older pages via before_seq cursor. Returned ascending for render. */
  async history(
    conversationId: string,
    limit: number,
    beforeSeq: number | undefined,
    viewerId: string,
  ): Promise<MessageDto[]> {
    const conds = [eq(messages.conversationId, conversationId)];
    if (beforeSeq !== undefined) conds.push(lt(messages.seq, beforeSeq));
    const rows = await this.select()
      .where(and(...conds))
      .orderBy(desc(messages.seq))
      .limit(limit);
    return (await this.normalize(rows, viewerId)).reverse();
  }

  /** Reconnect backfill: everything with seq > after_seq, ascending. */
  async backfill(
    conversationId: string,
    afterSeq: number,
    limit: number,
    viewerId: string,
  ): Promise<MessageDto[]> {
    const rows = await this.select()
      .where(and(eq(messages.conversationId, conversationId), gt(messages.seq, afterSeq)))
      .orderBy(asc(messages.seq))
      .limit(limit);
    return this.normalize(rows, viewerId);
  }

  markRead(conversationId: string, userId: string, seq: number) {
    return this.db.execute(sql`
      UPDATE conversation_members
      SET last_read_seq = GREATEST(last_read_seq, ${seq})
      WHERE conversation_id = ${conversationId} AND user_id = ${userId}
    `);
  }
}
