import { and, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { messageReactions, messages } from '../../db/schema.js';
import { isReactionKey, REACTION_GLYPH, REACTION_KEYS, type ReactionKey } from './reactions.constants.js';

export interface ReactionDto {
  key: ReactionKey;
  emoji: string;
  count: number;
  reactedByMe: boolean;
  /** First few reactor names (capped server-side) — powers the accessible name + who-popover. */
  reactedBy: string[];
}

export class ReactionsRepo {
  constructor(private readonly db: Db) {}

  /**
   * Batch-load reaction aggregates for a page of messages — mirrors AttachmentsRepo.forMessages
   * so a history page stays a constant number of queries regardless of page size.
   */
  async forMessages(messageIds: string[], viewerId: string): Promise<Map<string, ReactionDto[]>> {
    const map = new Map<string, ReactionDto[]>();
    if (messageIds.length === 0) return map;

    const result = await this.db.execute(sql`
      SELECT r.message_id,
             r.reaction_key,
             count(*)::int AS count,
             bool_or(r.user_id = ${viewerId}) AS reacted_by_me,
             (array_agg(u.name ORDER BY r.created_at))[1:8] AS reacted_by
      FROM message_reactions r
      JOIN users u ON u.id = r.user_id
      WHERE r.message_id IN (${sql.join(
        messageIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
      GROUP BY r.message_id, r.reaction_key
    `);

    for (const row of result.rows as Record<string, unknown>[]) {
      const key = row.reaction_key;
      if (!isReactionKey(key)) continue; // retired key → skip, never crash a page
      const messageId = row.message_id as string;
      const list = map.get(messageId) ?? [];
      list.push({
        key,
        emoji: REACTION_GLYPH[key],
        count: Number(row.count), // ::int cast above — otherwise pg returns bigint as a string
        reactedByMe: Boolean(row.reacted_by_me),
        reactedBy: (row.reacted_by as string[] | null) ?? [],
      });
      map.set(messageId, list);
    }

    // Curated-set order, so the same message reads identically for everyone.
    for (const list of map.values()) {
      list.sort((a, b) => REACTION_KEYS.indexOf(a.key) - REACTION_KEYS.indexOf(b.key));
    }
    return map;
  }

  /** Does this message exist AND belong to this conversation? (Closes the cross-conversation oracle.) */
  async messageInConversation(messageId: string, conversationId: string): Promise<boolean> {
    const rows = await this.db
      .select({ x: sql`1` })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId)))
      .limit(1);
    return rows.length > 0;
  }

  /** Upsert my reaction — choosing another key REPLACES mine (one per person). */
  async set(messageId: string, userId: string, reactionKey: ReactionKey): Promise<void> {
    await this.db
      .insert(messageReactions)
      .values({ messageId, userId, reactionKey })
      .onConflictDoUpdate({
        target: [messageReactions.messageId, messageReactions.userId],
        set: { reactionKey, createdAt: new Date() },
      });
  }

  /** Remove my reaction. Idempotent — absence is success. Returns the removed key, if any. */
  async clear(messageId: string, userId: string): Promise<ReactionKey | null> {
    const removed = await this.db
      .delete(messageReactions)
      .where(and(eq(messageReactions.messageId, messageId), eq(messageReactions.userId, userId)))
      .returning({ key: messageReactions.reactionKey });
    const key = removed[0]?.key;
    return isReactionKey(key) ? key : null;
  }

  /** Current count for one key on one message — the ABSOLUTE value the WS frame carries. */
  async countFor(messageId: string, reactionKey: ReactionKey): Promise<number> {
    const rows = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(messageReactions)
      .where(and(eq(messageReactions.messageId, messageId), eq(messageReactions.reactionKey, reactionKey)));
    return Number(rows[0]?.n ?? 0);
  }

  /** My current reaction on a message (used to emit a correct 'replaced' frame). */
  async mine(messageId: string, userId: string): Promise<ReactionKey | null> {
    const rows = await this.db
      .select({ key: messageReactions.reactionKey })
      .from(messageReactions)
      .where(and(eq(messageReactions.messageId, messageId), eq(messageReactions.userId, userId)))
      .limit(1);
    const key = rows[0]?.key;
    return isReactionKey(key) ? key : null;
  }
}
