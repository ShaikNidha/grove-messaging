import type { Message } from './api.js';

/**
 * Insert-or-reconcile a message into a list with NO double-insert (§4.5).
 * Priority: match an optimistic row by clientMsgId (replace in place), else dedupe by id,
 * else append. Always returned sorted ascending by seq.
 */
export function mergeMessage(list: Message[], incoming: Message): Message[] {
  let replaced = false;
  const next = list.map((m) => {
    if (incoming.clientMsgId && m.clientMsgId && m.clientMsgId === incoming.clientMsgId) {
      replaced = true;
      return incoming;
    }
    if (m.id === incoming.id) {
      replaced = true;
      return incoming;
    }
    return m;
  });
  if (!replaced) next.push(incoming);
  return next.sort((a, b) => a.seq - b.seq);
}

export function mergeMany(list: Message[], incoming: Message[]): Message[] {
  return incoming.reduce(mergeMessage, list);
}
