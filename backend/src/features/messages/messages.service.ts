import { randomUUID } from 'node:crypto';
import type { Db } from '../../db/client.js';
import { BadRequestError, ForbiddenError, NotFoundError, UnsupportedMediaError } from '../../lib/errors.js';
import type { RealtimeHub } from '../../realtime/hub.js';
import type { StorageProvider } from '../../storage/storage.js';
import { ConversationsRepo } from '../conversations/conversations.repo.js';
import { canPost } from '../conversations/permissions.js';
import { sanitizeFilename, verifyMime } from '../attachments/mime.js';
import { MessagesRepo, type StoredAttachment } from './messages.repo.js';

export interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

export class MessagesService {
  private readonly repo: MessagesRepo;
  private readonly conversations: ConversationsRepo;

  constructor(
    db: Db,
    private readonly hub?: RealtimeHub,
    private readonly storage?: StorageProvider,
  ) {
    this.repo = new MessagesRepo(db);
    this.conversations = new ConversationsRepo(db);
  }

  private async assertMember(conversationId: string, userId: string) {
    if (!(await this.conversations.isMember(conversationId, userId))) throw new NotFoundError();
  }

  private storageKey(): string {
    const now = new Date();
    const yyyy = now.getUTCFullYear();
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    return `${yyyy}/${mm}/${randomUUID()}`;
  }

  async send(
    userId: string,
    conversationId: string,
    body: string | undefined,
    files: UploadedFile[],
    clientMsgId?: string,
    voiceMeta?: { durationMs?: number; waveformPeaks?: number[] | null },
    opts?: { scheduledMessageId?: string },
  ) {
    const meta = await this.conversations.getMeta(conversationId);
    if (!meta) throw new NotFoundError();
    const memberRole = await this.conversations.memberRole(conversationId, userId);
    if (memberRole === null) throw new NotFoundError(); // non-member: no existence oracle
    const globalRole = (await this.conversations.globalRole(userId)) ?? 'user';
    if (!canPost(meta.type, { memberRole, globalRole })) {
      throw new ForbiddenError('This channel is read-only', 'READ_ONLY');
    }

    const trimmed = body?.trim() || undefined;
    if (!trimmed && files.length === 0) {
      throw new BadRequestError('A message must have text or an attachment', 'EMPTY_MESSAGE');
    }

    // Verify + store each file BEFORE the DB write; compensate (delete blobs) if the tx fails.
    const stored: StoredAttachment[] = [];
    if (files.length > 0) {
      if (!this.storage) throw new Error('storage not configured');
      for (const f of files) {
        const mime = await verifyMime(f.buffer);
        if (!mime) {
          await this.cleanup(stored);
          throw new UnsupportedMediaError();
        }
        const key = this.storageKey();
        await this.storage.put(key, f.buffer);
        stored.push({
          storageKey: key,
          originalFileName: sanitizeFilename(f.originalname),
          mimeType: mime,
          sizeBytes: f.size,
        });
      }
      // Voice metadata applies to a single-file (voice) message; attach to that one file.
      if (voiceMeta && stored.length === 1 && stored[0]) {
        stored[0].durationMs = voiceMeta.durationMs ?? null;
        stored[0].waveformPeaks = voiceMeta.waveformPeaks ?? null;
      }
    }

    let message;
    try {
      message = await this.repo.insert(conversationId, userId, trimmed ?? null, stored, opts?.scheduledMessageId);
    } catch (err) {
      await this.cleanup(stored);
      throw err;
    }

    if (this.hub) {
      const memberIds = await this.conversations.listMemberIds(conversationId);
      this.hub.publishToUsers(memberIds, {
        type: 'new-message',
        payload: { conversationId, message: { ...message, clientMsgId } },
      });
    }
    return message;
  }

  private async cleanup(stored: StoredAttachment[]) {
    if (!this.storage) return;
    await Promise.allSettled(stored.map((s) => this.storage!.delete(s.storageKey)));
  }

  async history(userId: string, conversationId: string, limit: number, beforeSeq?: number) {
    await this.assertMember(conversationId, userId);
    return this.repo.history(conversationId, limit, beforeSeq, userId);
  }

  async backfill(userId: string, conversationId: string, afterSeq: number, limit: number) {
    await this.assertMember(conversationId, userId);
    return this.repo.backfill(conversationId, afterSeq, limit, userId);
  }

  async markRead(userId: string, conversationId: string, seq: number) {
    await this.assertMember(conversationId, userId);
    await this.repo.markRead(conversationId, userId, seq);
    // Notify the user's OTHER devices to update their unread badge.
    this.hub?.publishToUsers([userId], {
      type: 'unread-update',
      payload: { conversationId, unread: 0 },
    });
  }
}
