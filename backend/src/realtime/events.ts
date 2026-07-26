import type { MessageDto } from '../features/messages/messages.repo.js';

/** Server → client event frames. WS is delivery-only; clients never write over the socket. */
export type ServerEvent =
  | { type: 'ready' }
  | { type: 'new-message'; payload: { conversationId: string; message: MessageDto & { clientMsgId?: string } } }
  | { type: 'unread-update'; payload: { conversationId: string; unread: number } }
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
