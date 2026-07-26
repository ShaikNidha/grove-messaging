import type { Readable } from 'node:stream';
import type { Db } from '../../db/client.js';
import { NotFoundError } from '../../lib/errors.js';
import type { StorageProvider } from '../../storage/storage.js';
import { ConversationsRepo } from '../conversations/conversations.repo.js';
import { AttachmentsRepo } from './attachments.repo.js';

export interface DownloadResult {
  stream: Readable;
  mimeType: string;
  originalFileName: string;
  sizeBytes: number;
}

export class AttachmentsService {
  private readonly repo: AttachmentsRepo;
  private readonly conversations: ConversationsRepo;

  constructor(
    db: Db,
    private readonly storage: StorageProvider,
  ) {
    this.repo = new AttachmentsRepo(db);
    this.conversations = new ConversationsRepo(db);
  }

  /** Membership-checked download. Non-member or missing → 404 (no existence oracle). */
  async download(userId: string, attachmentId: string): Promise<DownloadResult> {
    const row = await this.repo.forDownload(attachmentId);
    if (!row) throw new NotFoundError();
    if (!(await this.conversations.isMember(row.conversationId, userId))) throw new NotFoundError();
    let stream: Readable;
    try {
      stream = await this.storage.get(row.storageKey);
    } catch {
      throw new NotFoundError();
    }
    return {
      stream,
      mimeType: row.mimeType,
      originalFileName: row.originalFileName,
      sizeBytes: Number(row.sizeBytes),
    };
  }
}
