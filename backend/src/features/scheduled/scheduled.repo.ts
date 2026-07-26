import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { messages, scheduledMessages, type ScheduledMessage } from '../../db/schema.js';

export interface CreateScheduled {
  conversationId: string;
  senderId: string;
  body: string;
  scheduledFor: Date;
  authorTz: string;
  clientMsgId?: string;
}

export class ScheduledRepo {
  constructor(private readonly db: Db) {}

  async create(input: CreateScheduled): Promise<ScheduledMessage> {
    const rows = await this.db
      .insert(scheduledMessages)
      .values({
        conversationId: input.conversationId,
        senderId: input.senderId,
        body: input.body,
        scheduledFor: input.scheduledFor,
        authorTz: input.authorTz,
        clientMsgId: input.clientMsgId ?? null,
      })
      .returning();
    return rows[0]!;
  }

  listForSender(senderId: string, opts: { conversationId?: string; status: ScheduledMessage['status'] }) {
    const conds = [eq(scheduledMessages.senderId, senderId), eq(scheduledMessages.status, opts.status)];
    if (opts.conversationId) conds.push(eq(scheduledMessages.conversationId, opts.conversationId));
    return this.db
      .select()
      .from(scheduledMessages)
      .where(and(...conds))
      .orderBy(scheduledMessages.scheduledFor);
  }

  /** Atomic cancel: only the owner, only while pending. Returns the outcome. */
  async cancel(id: string, senderId: string): Promise<'canceled' | 'not_found' | 'already_resolved'> {
    const canceled = await this.db
      .update(scheduledMessages)
      .set({ status: 'canceled', updatedAt: new Date() })
      .where(
        and(
          eq(scheduledMessages.id, id),
          eq(scheduledMessages.senderId, senderId),
          eq(scheduledMessages.status, 'pending'),
        ),
      )
      .returning({ id: scheduledMessages.id });
    if (canceled[0]) return 'canceled';
    // Distinguish "not owner/not found" from "exists but already claimed/sent".
    const exists = await this.db
      .select({ id: scheduledMessages.id })
      .from(scheduledMessages)
      .where(and(eq(scheduledMessages.id, id), eq(scheduledMessages.senderId, senderId)))
      .limit(1);
    return exists[0] ? 'already_resolved' : 'not_found';
  }

  /** Claim due pending rows atomically (multi-replica-safe). Raw SQL returns snake_case → map. */
  async claimDue(batch: number): Promise<ScheduledMessage[]> {
    const result = await this.db.execute(sql`
      UPDATE scheduled_messages SET status='sending', attempts=attempts+1, updated_at=now()
      WHERE id IN (
        SELECT id FROM scheduled_messages
        WHERE status='pending' AND scheduled_for <= now()
        ORDER BY scheduled_for
        LIMIT ${batch}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING *
    `);
    return (result.rows as Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      conversationId: r.conversation_id as string,
      senderId: r.sender_id as string,
      body: r.body as string,
      clientMsgId: (r.client_msg_id as string | null) ?? null,
      scheduledFor: new Date(r.scheduled_for as string),
      authorTz: r.author_tz as string,
      status: r.status as ScheduledMessage['status'],
      attempts: Number(r.attempts),
      sentMessageId: (r.sent_message_id as string | null) ?? null,
      lastError: (r.last_error as string | null) ?? null,
      createdAt: new Date(r.created_at as string),
      updatedAt: new Date(r.updated_at as string),
    }));
  }

  markSent(id: string, sentMessageId: string) {
    return this.db
      .update(scheduledMessages)
      .set({ status: 'sent', sentMessageId, updatedAt: new Date() })
      .where(eq(scheduledMessages.id, id));
  }

  markStatus(id: string, status: ScheduledMessage['status'], lastError?: string) {
    return this.db
      .update(scheduledMessages)
      .set({ status, lastError: lastError ?? null, updatedAt: new Date() })
      .where(eq(scheduledMessages.id, id));
  }

  /** Retry: back to pending (transient error under the attempt cap). */
  retryLater(id: string, lastError: string) {
    return this.db
      .update(scheduledMessages)
      .set({ status: 'pending', lastError, updatedAt: new Date() })
      .where(eq(scheduledMessages.id, id));
  }

  /** Reclaim rows stuck in 'sending' by a crash (older than staleMs). */
  reclaimStale(staleMs: number) {
    return this.db.execute(sql`
      UPDATE scheduled_messages SET status='pending', updated_at=now()
      WHERE status='sending' AND updated_at < now() - (${staleMs} || ' milliseconds')::interval
    `);
  }

  /** The already-committed message for a scheduled row (idempotent-redelivery reconcile). */
  async findDeliveredMessageId(scheduledMessageId: string): Promise<string | null> {
    const rows = await this.db
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.scheduledMessageId, scheduledMessageId))
      .limit(1);
    return rows[0]?.id ?? null;
  }
}
