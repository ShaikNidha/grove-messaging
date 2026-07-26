import type { MessageDto } from '../features/messages/messages.repo.js';
import type { ReactionKey } from '../features/reactions/reactions.constants.js';

/** Server → client event frames. WS is delivery-only; clients never write over the socket. */
export type ServerEvent =
  | { type: 'ready' }
  | { type: 'new-message'; payload: { conversationId: string; message: MessageDto & { clientMsgId?: string } } }
  | { type: 'unread-update'; payload: { conversationId: string; unread: number } }
  /**
   * One frame with an `action` discriminator (mirroring membership-changed), carrying the
   * ABSOLUTE post-mutation count — never a delta. The hub is deliberately lossy and reactions
   * have no seq/backfill to reconcile with, so a dropped delta would be permanently wrong;
   * absolute counts self-heal. `actorId` (not reactedByMe) because encode() runs once
   * outside the fan-out loop — no viewer-specific field may appear in a frame.
   */
  | {
      type: 'reaction-changed';
      payload: {
        conversationId: string;
        messageId: string;
        key: ReactionKey;
        action: 'added' | 'removed';
        actorId: string;
        count: number;
      };
    }
  /**
   * Per-user, so it goes ONLY to the actor's own sockets — exactly how markRead notifies a
   * user's other devices. Without it, a second tab shows a permanently stale sidebar order.
   */
  | { type: 'conversation-pin-changed'; payload: { conversationId: string; pinnedAt: string | null } }
  | {
      type: 'membership-changed';
      payload: {
        conversationId: string;
        action: 'added' | 'removed' | 'renamed' | 'deleted';
        userId?: string;
      };
    };

export function encode(event: ServerEvent): string {
  return JSON.stringify(event);
}
