import type { Db } from '../../db/client.js';
import { NotFoundError } from '../../lib/errors.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import { ConversationsRepo } from '../conversations/conversations.repo.js';
import { canReact } from '../conversations/permissions.js';
import type { ReactionKey } from './reactions.constants.js';
import { ReactionsRepo } from './reactions.repo.js';

export class ReactionsService {
  private readonly repo: ReactionsRepo;
  private readonly conversations: ConversationsRepo;

  constructor(
    db: Db,
    private readonly hub?: RealtimeHub,
  ) {
    this.repo = new ReactionsRepo(db);
    this.conversations = new ConversationsRepo(db);
  }

  /**
   * Membership first (404 — no existence oracle), then the message must actually belong to
   * THIS conversation (closes a cross-conversation write oracle), then the permission.
   */
  private async assertCanReact(conversationId: string, messageId: string, userId: string) {
    const meta = await this.conversations.getMeta(conversationId);
    if (!meta) throw new NotFoundError();
    const memberRole = await this.conversations.memberRole(conversationId, userId);
    if (memberRole === null) throw new NotFoundError();
    if (!(await this.repo.messageInConversation(messageId, conversationId))) throw new NotFoundError();
    const globalRole = (await this.conversations.globalRole(userId)) ?? 'user';
    if (!canReact(meta.type, { memberRole, globalRole })) throw new NotFoundError();
  }

  private async publish(
    conversationId: string,
    messageId: string,
    key: ReactionKey,
    action: 'added' | 'removed',
    actorId: string,
  ) {
    if (!this.hub) return;
    const count = await this.repo.countFor(messageId, key);
    const memberIds = await this.conversations.listMemberIds(conversationId);
    this.hub.publishToUsers(memberIds, {
      type: 'reaction-changed',
      payload: { conversationId, messageId, key, action, actorId, count },
    });
  }

  /** Set my reaction. One per person: choosing another key replaces mine (and both frames fire). */
  async react(userId: string, conversationId: string, messageId: string, key: ReactionKey): Promise<void> {
    await this.assertCanReact(conversationId, messageId, userId);
    const previous = await this.repo.mine(messageId, userId);
    if (previous === key) return; // idempotent no-op — no frame, no churn
    await this.repo.set(messageId, userId, key);
    if (previous) await this.publish(conversationId, messageId, previous, 'removed', userId);
    await this.publish(conversationId, messageId, key, 'added', userId);
  }

  /** Remove my reaction. Idempotent — absence is success (204, never 404). */
  async unreact(userId: string, conversationId: string, messageId: string): Promise<void> {
    await this.assertCanReact(conversationId, messageId, userId);
    const removed = await this.repo.clear(messageId, userId);
    if (removed) await this.publish(conversationId, messageId, removed, 'removed', userId);
  }
}
