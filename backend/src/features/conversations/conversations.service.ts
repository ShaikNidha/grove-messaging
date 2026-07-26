import type { Db } from '../../db/client.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../lib/errors.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import type { StorageProvider } from '../../storage/storage.js';
import { AttachmentsRepo } from '../attachments/attachments.repo.js';
import { QuietHoursService } from '../quiet-hours/quiet-hours.service.js';
import { ConversationsRepo } from './conversations.repo.js';
import { canCreateBroadcast, canManage, canRemoveMember, type Actor } from './permissions.js';

export class ConversationsService {
  private readonly repo: ConversationsRepo;
  private readonly attachments: AttachmentsRepo;
  private readonly quietHours: QuietHoursService;
  constructor(
    db: Db,
    private readonly hub?: RealtimeHub,
    private readonly storage?: StorageProvider,
  ) {
    this.repo = new ConversationsRepo(db);
    this.attachments = new AttachmentsRepo(db);
    this.quietHours = new QuietHoursService(db);
  }

  // ---- direct (M2) ----
  async createDirect(currentUserId: string, otherUserId: string) {
    if (currentUserId === otherUserId) {
      throw new BadRequestError('Cannot start a direct conversation with yourself', 'DIRECT_WITH_SELF');
    }
    const exists = await this.repo.existingUserIds([otherUserId]);
    if (!exists.has(otherUserId)) throw new NotFoundError('User not found', 'USER_NOT_FOUND');
    return this.repo.findOrCreateDirect(currentUserId, otherUserId);
  }

  list(userId: string) {
    return this.repo.listForUser(userId);
  }

  async get(userId: string, conversationId: string) {
    if (!(await this.repo.isMember(conversationId, userId))) throw new NotFoundError();
    const meta = await this.repo.getMeta(conversationId);
    if (!meta) throw new NotFoundError();
    // A DM stores no name of its own, so name it for THIS viewer: the person they're talking to.
    // Also surface the counterpart's next quiet-hours end (if they're in focus now) so the composer
    // can offer to schedule for when they're back. Minimal disclosure: only "quiet until T".
    let name = meta.name;
    let counterpartQuietUntil: string | null = null;
    if (meta.type === 'direct') {
      const other = await this.repo.directCounterpart(conversationId, userId);
      if (other) {
        name = other.name;
        counterpartQuietUntil = await this.quietHours.quietUntil(other.id);
      }
    }
    return { ...meta, name, counterpartQuietUntil };
  }

  requireMember(userId: string, conversationId: string) {
    return this.repo.isMember(conversationId, userId);
  }

  /** Pin/unpin for me only. Non-member → 404 (no existence oracle). */
  async setPinned(userId: string, conversationId: string, pinned: boolean): Promise<void> {
    if (!(await this.repo.isMember(conversationId, userId))) throw new NotFoundError();
    await this.repo.setPinned(conversationId, userId, pinned);
    const at = await this.repo.pinnedAt(conversationId, userId);
    // Only my own devices care — this changes nobody else's ordering.
    this.hub?.publishToUsers([userId], {
      type: 'conversation-pin-changed',
      payload: { conversationId, pinnedAt: at ? at.toISOString() : null },
    });
  }

  // ---- helpers ----
  private async actor(conversationId: string, userId: string): Promise<Actor> {
    const [memberRole, globalRole] = await Promise.all([
      this.repo.memberRole(conversationId, userId),
      this.repo.globalRole(userId),
    ]);
    return { memberRole, globalRole: globalRole ?? 'user' };
  }

  private async validateMembers(memberIds: string[]) {
    const existing = await this.repo.existingUserIds(memberIds);
    const missing = memberIds.find((id) => !existing.has(id));
    if (missing) throw new NotFoundError('One or more users not found', 'USER_NOT_FOUND');
  }

  private notify(userIds: Iterable<string>, action: 'added' | 'removed' | 'renamed' | 'deleted', conversationId: string, userId?: string) {
    this.hub?.publishToUsers(userIds, { type: 'membership-changed', payload: { conversationId, action, userId } });
  }

  // ---- group / broadcast (M4) ----
  async createGroup(creatorId: string, name: string, memberIds: string[]) {
    await this.validateMembers(memberIds);
    const id = await this.repo.createChannel('group', name, creatorId, memberIds);
    this.notify(await this.repo.listMemberIds(id), 'added', id);
    return id;
  }

  async createBroadcast(creatorId: string, globalRole: 'user' | 'admin', name: string, memberIds: string[]) {
    if (!canCreateBroadcast({ memberRole: null, globalRole })) throw new ForbiddenError();
    await this.validateMembers(memberIds);
    const id = await this.repo.createChannel('broadcast', name, creatorId, memberIds);
    this.notify(await this.repo.listMemberIds(id), 'added', id);
    return id;
  }

  private async assertManage(conversationId: string, userId: string) {
    const meta = await this.repo.getMeta(conversationId);
    if (!meta) throw new NotFoundError();
    const actor = await this.actor(conversationId, userId);
    if (actor.memberRole === null) throw new NotFoundError(); // non-member: no existence oracle
    if (!canManage(actor)) throw new ForbiddenError();
    return meta;
  }

  async rename(userId: string, conversationId: string, name: string) {
    const meta = await this.assertManage(conversationId, userId);
    if (meta.type === 'direct') throw new BadRequestError('Cannot rename a direct conversation', 'CANNOT_RENAME_DIRECT');
    await this.repo.rename(conversationId, name);
    this.notify(await this.repo.listMemberIds(conversationId), 'renamed', conversationId);
  }

  async remove(userId: string, conversationId: string) {
    await this.assertManage(conversationId, userId);
    const members = await this.repo.listMemberIds(conversationId);
    // Collect blob keys BEFORE the row cascade wipes them, then delete rows, then delete blobs
    // (best-effort). DB cascade only clears rows — physical files must be removed explicitly (§4.4).
    const keys = this.storage ? await this.attachments.storageKeysForConversation(conversationId) : [];
    await this.repo.delete(conversationId);
    if (this.storage && keys.length) {
      await Promise.allSettled(keys.map((k) => this.storage!.delete(k)));
    }
    this.notify(members, 'deleted', conversationId);
  }

  async addMembers(userId: string, conversationId: string, userIds: string[]) {
    const meta = await this.assertManage(conversationId, userId);
    if (meta.type === 'direct') throw new BadRequestError('Cannot modify a direct conversation', 'CANNOT_MODIFY_DIRECT');
    await this.validateMembers(userIds);
    await this.repo.addMembers(conversationId, userIds);
    this.notify(await this.repo.listMemberIds(conversationId), 'added', conversationId);
  }

  async removeMember(userId: string, conversationId: string, targetUserId: string) {
    const meta = await this.repo.getMeta(conversationId);
    if (!meta) throw new NotFoundError();
    const actor = await this.actor(conversationId, userId);
    if (actor.memberRole === null) throw new NotFoundError();
    const isSelf = userId === targetUserId;
    if (!canRemoveMember(actor, isSelf)) throw new ForbiddenError();
    if (meta.type === 'direct') throw new BadRequestError('Cannot modify a direct conversation', 'CANNOT_MODIFY_DIRECT');

    // Owner leaving: promote the earliest-joined other member so the channel keeps an owner.
    if (isSelf && actor.memberRole === 'owner') {
      const heir = await this.repo.earliestOtherMember(conversationId, userId);
      if (heir) await this.repo.promoteToOwner(conversationId, heir);
    }

    const affected = await this.repo.listMemberIds(conversationId); // includes target, before removal
    await this.repo.removeMember(conversationId, targetUserId);
    this.notify(affected, 'removed', conversationId, targetUserId);
  }
}
