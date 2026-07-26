import { config } from '../../config/env.js';
import type { Db } from '../../db/client.js';
import { AppError, ForbiddenError, NotFoundError } from '../../lib/errors.js';
import type { MessagesService } from '../messages/messages.service.js';
import { ConversationsRepo } from '../conversations/conversations.repo.js';
import { canPost } from '../conversations/permissions.js';
import { ScheduledRepo } from './scheduled.repo.js';
import type { ScheduleInput } from './scheduled.schemas.js';
import type { ScheduledMessage } from '../../db/schema.js';

export class ScheduledService {
  private readonly repo: ScheduledRepo;
  private readonly conversations: ConversationsRepo;

  constructor(
    db: Db,
    private readonly messages: MessagesService,
  ) {
    this.repo = new ScheduledRepo(db);
    this.conversations = new ConversationsRepo(db);
  }

  /** Fail-fast membership + posting check (re-checked again at delivery). */
  private async assertCanPost(conversationId: string, userId: string) {
    const meta = await this.conversations.getMeta(conversationId);
    if (!meta) throw new NotFoundError();
    const memberRole = await this.conversations.memberRole(conversationId, userId);
    if (memberRole === null) throw new NotFoundError();
    const globalRole = (await this.conversations.globalRole(userId)) ?? 'user';
    if (!canPost(meta.type, { memberRole, globalRole })) {
      throw new ForbiddenError('This channel is read-only', 'READ_ONLY');
    }
  }

  async schedule(userId: string, conversationId: string, input: ScheduleInput) {
    await this.assertCanPost(conversationId, userId);
    return this.repo.create({
      conversationId,
      senderId: userId,
      body: input.body,
      scheduledFor: new Date(input.scheduledFor),
      authorTz: input.authorTz,
      clientMsgId: input.clientMsgId,
    });
  }

  list(userId: string, opts: { conversationId?: string; status: ScheduledMessage['status'] }) {
    return this.repo.listForSender(userId, opts);
  }

  async cancel(userId: string, id: string): Promise<void> {
    const outcome = await this.repo.cancel(id, userId);
    if (outcome === 'not_found') throw new NotFoundError();
    if (outcome === 'already_resolved') throw new AppError(409, 'ALREADY_RESOLVED', 'This message was already sent or canceled');
  }

  /** Called by the ticker. Claims due rows and delivers each through the normal send path. */
  async deliverDue(batch = config.SCHEDULE_BATCH): Promise<{ delivered: number; skipped: number; retried: number }> {
    const claimed = await this.repo.claimDue(batch);
    let delivered = 0;
    let skipped = 0;
    let retried = 0;
    for (const row of claimed) {
      try {
        const msg = await this.messages.send(
          row.senderId,
          row.conversationId,
          row.body,
          [],
          row.clientMsgId ?? undefined,
          undefined,
          { scheduledMessageId: row.id },
        );
        await this.repo.markSent(row.id, msg.id);
        delivered += 1;
      } catch (err) {
        const code = (err as { code?: string }).code;
        // Idempotent redelivery: the message already exists → reconcile to sent, no double fan-out.
        if (code === '23505') {
          const existing = await this.repo.findDeliveredMessageId(row.id);
          if (existing) await this.repo.markSent(row.id, existing);
          else await this.repo.markStatus(row.id, 'sent');
          delivered += 1;
          continue;
        }
        // Deterministic precondition failures (world changed) → terminal skip, no retry.
        if (err instanceof NotFoundError || err instanceof ForbiddenError) {
          const reason = err instanceof ForbiddenError ? 'permission_lost' : 'sender_not_member';
          await this.repo.markStatus(row.id, 'skipped', reason);
          skipped += 1;
          continue;
        }
        // Transient → retry until the attempt cap, then fail.
        const message = err instanceof Error ? err.message : 'delivery error';
        if (row.attempts >= config.SCHEDULE_MAX_ATTEMPTS) {
          await this.repo.markStatus(row.id, 'failed', message);
        } else {
          await this.repo.retryLater(row.id, message);
          retried += 1;
        }
      }
    }
    return { delivered, skipped, retried };
  }

  reclaimStale() {
    return this.repo.reclaimStale(config.SCHEDULE_STALE_SENDING_MS);
  }
}
