import { useMutation, useQueryClient } from '@tanstack/react-query';
import { react, unreact, REACTION_GLYPH, type Message, type ReactionKey } from './api.js';

/** Apply a reaction change to one message in the cache. Pure, so the WS handler reuses it. */
export function applyReaction(
  m: Message,
  key: ReactionKey,
  mine: boolean,
  selfName: string,
  removeOnly = false,
): Message {
  const others = m.reactions.filter((r) => r.key !== key);
  const existing = m.reactions.find((r) => r.key === key);

  if (removeOnly) {
    if (!existing) return m;
    const count = existing.count - 1;
    const next = count <= 0 ? others : [...others, { ...existing, count, reactedByMe: false }];
    return { ...m, reactions: sortByKey(next) };
  }

  const count = (existing?.count ?? 0) + 1;
  const reactedBy = existing ? [...existing.reactedBy, selfName].slice(0, 8) : [selfName];
  return {
    ...m,
    reactions: sortByKey([
      ...others,
      { key, emoji: REACTION_GLYPH[key], count, reactedByMe: mine, reactedBy },
    ]),
  };
}

const ORDER: ReactionKey[] = ['up', 'check', 'eyes', 'thanks', 'celebrate', 'question'];
function sortByKey<T extends { key: ReactionKey }>(list: T[]): T[] {
  return [...list].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
}

/**
 * Toggle my reaction. One per person: picking a different key replaces mine.
 * Optimistic (a reaction is reversible and non-authoritative); the WS echo reconciles.
 */
export function useReact(conversationId: string, selfName: string) {
  const qc = useQueryClient();
  const key = ['messages', conversationId];

  return useMutation({
    mutationFn: ({ messageId, key: rk, remove }: { messageId: string; key: ReactionKey; remove: boolean }) =>
      remove ? unreact(conversationId, messageId) : react(conversationId, messageId, rk),

    onMutate: ({ messageId, key: rk, remove }) => {
      const prev = qc.getQueryData<Message[]>(key);
      qc.setQueryData<Message[]>(key, (list) =>
        (list ?? []).map((m) => {
          if (m.id !== messageId) return m;
          // Replace-on-new: drop my previous reaction first.
          const minePrev = m.reactions.find((r) => r.reactedByMe);
          let next = m;
          if (minePrev) next = applyReaction(next, minePrev.key, false, selfName, true);
          return remove ? next : applyReaction(next, rk, true, selfName);
        }),
      );
      return { prev };
    },

    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(key, ctx.prev); // silent revert
    },
  });
}
