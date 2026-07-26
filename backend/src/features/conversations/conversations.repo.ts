import { and, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { conversationMembers, conversations, users } from '../../db/schema.js';

export interface ConversationListRow {
  id: string;
  type: 'direct' | 'group' | 'broadcast';
  title: string | null;
  otherUserId: string | null;
  lastMessageBody: string | null;
  lastAttachmentMime: string | null;
  lastAttachmentDurationMs: number | null;
  lastSeq: number | null;
  lastMessageAt: string | null;
  unreadCount: number;
  /** ISO instant when I pinned this, or null. Not a boolean — the client re-sorts optimistically. */
  pinnedAt: string | null;
}

export class ConversationsRepo {
  constructor(private readonly db: Db) {}

  static directKey(a: string, b: string): string {
    return [a, b].sort().join(':');
  }

  async isMember(conversationId: string, userId: string): Promise<boolean> {
    const rows = await this.db
      .select({ x: sql`1` })
      .from(conversationMembers)
      .where(
        and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)),
      )
      .limit(1);
    return rows.length > 0;
  }

  /**
   * Create-or-reuse the single direct conversation for a pair. Race-proof: concurrent
   * creators collide on conv_direct_key_uq; the loser re-selects the winner's row.
   * Returns { id, created }.
   */
  async findOrCreateDirect(userA: string, userB: string): Promise<{ id: string; created: boolean }> {
    const key = ConversationsRepo.directKey(userA, userB);

    const existing = await this.db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.directKey, key))
      .limit(1);
    if (existing[0]) return { id: existing[0].id, created: false };

    try {
      return await this.db.transaction(async (tx) => {
        const inserted = await tx
          .insert(conversations)
          .values({ type: 'direct', directKey: key, createdBy: userA })
          .returning({ id: conversations.id });
        const convId = inserted[0]!.id;
        await tx.insert(conversationMembers).values([
          { conversationId: convId, userId: userA, role: 'member' },
          { conversationId: convId, userId: userB, role: 'member' },
        ]);
        return { id: convId, created: true };
      });
    } catch (err) {
      // Unique violation (23505): another request created it first — re-select.
      if ((err as { code?: string }).code === '23505') {
        const row = await this.db
          .select({ id: conversations.id })
          .from(conversations)
          .where(eq(conversations.directKey, key))
          .limit(1);
        if (row[0]) return { id: row[0].id, created: false };
      }
      throw err;
    }
  }

  /** One round-trip: preview + recency + unread, plus the other participant for direct threads. */
  async listForUser(userId: string): Promise<ConversationListRow[]> {
    const result = await this.db.execute(sql`
      SELECT
        c.id,
        c.type,
        CASE WHEN c.type = 'direct' THEN other.name ELSE c.name END AS title,
        other.id AS other_user_id,
        lm.body AS last_message_body,
        la.mime_type AS last_attachment_mime,
        la.duration_ms AS last_attachment_duration_ms,
        lm.seq AS last_seq,
        lm.created_at AS last_message_at,
        cm.pinned_at AS pinned_at,
        COALESCE(u.unread_count, 0) AS unread_count
      FROM conversation_members cm
      JOIN conversations c ON c.id = cm.conversation_id
      LEFT JOIN LATERAL (
        SELECT m.id AS mid, m.body, m.seq, m.created_at
        FROM messages m
        WHERE m.conversation_id = c.id
        ORDER BY m.seq DESC
        LIMIT 1
      ) lm ON true
      LEFT JOIN LATERAL (
        SELECT a.mime_type, a.duration_ms
        FROM attachments a
        WHERE a.message_id = lm.mid
        ORDER BY a.created_at
        LIMIT 1
      ) la ON true
      LEFT JOIN LATERAL (
        SELECT count(*)::int AS unread_count
        FROM messages m
        WHERE m.conversation_id = c.id AND m.seq > cm.last_read_seq
      ) u ON true
      LEFT JOIN LATERAL (
        SELECT u2.id, u2.name
        FROM conversation_members m2
        JOIN users u2 ON u2.id = m2.user_id
        WHERE m2.conversation_id = c.id AND m2.user_id <> ${userId}
        LIMIT 1
      ) other ON c.type = 'direct'
      WHERE cm.user_id = ${userId}
      -- NULLS LAST already puts every unpinned row after every pinned one, so no boolean key
      -- is needed. c.id is a tie-breaker: two message-less conversations otherwise tie on
      -- lm.seq IS NULL and Postgres may order them differently across fetches (UI jitter).
      ORDER BY cm.pinned_at DESC NULLS LAST, lm.seq DESC NULLS LAST, c.id
    `);
    return (result.rows as Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      type: r.type as ConversationListRow['type'],
      title: (r.title as string | null) ?? null,
      otherUserId: (r.other_user_id as string | null) ?? null,
      lastMessageBody: (r.last_message_body as string | null) ?? null,
      lastAttachmentMime: (r.last_attachment_mime as string | null) ?? null,
      lastAttachmentDurationMs: r.last_attachment_duration_ms == null ? null : Number(r.last_attachment_duration_ms),
      lastSeq: r.last_seq === null ? null : Number(r.last_seq),
      lastMessageAt: (r.last_message_at as string | null) ?? null,
      unreadCount: Number(r.unread_count ?? 0),
      pinnedAt: r.pinned_at == null ? null : new Date(r.pinned_at as string).toISOString(),
    }));
  }

  async listMemberIds(conversationId: string): Promise<string[]> {
    const rows = await this.db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(eq(conversationMembers.conversationId, conversationId));
    return rows.map((r) => r.userId);
  }

  /**
   * The other participant in a direct conversation, from the viewer's perspective. A DM has no
   * `conversations.name` of its own, so its title IS the counterpart — the same rule the sidebar
   * applies inline via `CASE WHEN c.type = 'direct' THEN other.name`, kept in one place here so
   * the thread header and the sidebar row can never disagree.
   */
  async directCounterpart(conversationId: string, viewerId: string): Promise<{ id: string; name: string } | null> {
    const rows = await this.db
      .select({ id: users.id, name: users.name })
      .from(conversationMembers)
      .innerJoin(users, eq(users.id, conversationMembers.userId))
      .where(and(eq(conversationMembers.conversationId, conversationId), ne(conversationMembers.userId, viewerId)))
      .limit(1);
    return rows[0] ?? null;
  }

  async getMeta(conversationId: string) {
    const rows = await this.db
      .select({ id: conversations.id, type: conversations.type, name: conversations.name })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .limit(1);
    return rows[0] ?? null;
  }

  /** The actor's role within a conversation, or null if not a member. */
  async memberRole(conversationId: string, userId: string): Promise<'owner' | 'member' | null> {
    const rows = await this.db
      .select({ role: conversationMembers.role })
      .from(conversationMembers)
      .where(
        and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)),
      )
      .limit(1);
    return rows[0]?.role ?? null;
  }

  async createChannel(
    type: 'group' | 'broadcast',
    name: string,
    creatorId: string,
    memberIds: string[],
  ): Promise<string> {
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(conversations)
        .values({ type, name, createdBy: creatorId })
        .returning({ id: conversations.id });
      const convId = inserted[0]!.id;
      // creator = owner; everyone else = member (deduped, creator not double-added)
      const uniqueMembers = [...new Set(memberIds.filter((id) => id !== creatorId))];
      await tx.insert(conversationMembers).values([
        { conversationId: convId, userId: creatorId, role: 'owner' },
        ...uniqueMembers.map((userId) => ({ conversationId: convId, userId, role: 'member' as const })),
      ]);
      return convId;
    });
  }

  rename(conversationId: string, name: string) {
    return this.db.update(conversations).set({ name }).where(eq(conversations.id, conversationId));
  }

  /** Delete conversation; cascade removes members/messages/attachments rows. (Blob cleanup lands in M5.) */
  delete(conversationId: string) {
    return this.db.delete(conversations).where(eq(conversations.id, conversationId));
  }

  async addMembers(conversationId: string, userIds: string[]): Promise<void> {
    const existing = new Set(await this.listMemberIds(conversationId));
    const fresh = [...new Set(userIds)].filter((id) => !existing.has(id));
    if (fresh.length === 0) return;
    await this.db
      .insert(conversationMembers)
      .values(fresh.map((userId) => ({ conversationId, userId, role: 'member' as const })));
  }

  removeMember(conversationId: string, userId: string) {
    return this.db
      .delete(conversationMembers)
      .where(
        and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)),
      );
  }

  /** Earliest-joined non-owner member (for ownership transfer on owner-leave). */
  async earliestOtherMember(conversationId: string, excludeUserId: string): Promise<string | null> {
    const rows = await this.db
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, conversationId),
          sql`${conversationMembers.userId} <> ${excludeUserId}`,
        ),
      )
      .orderBy(conversationMembers.joinedAt)
      .limit(1);
    return rows[0]?.userId ?? null;
  }

  promoteToOwner(conversationId: string, userId: string) {
    return this.db
      .update(conversationMembers)
      .set({ role: 'owner' })
      .where(
        and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)),
      );
  }

  /**
   * Pin for one user. COALESCE so a re-PUT is truly idempotent — a bare now() would silently
   * reorder the pinned group on a double-tap.
   */
  async setPinned(conversationId: string, userId: string, pinned: boolean) {
    return this.db
      .update(conversationMembers)
      .set({ pinnedAt: pinned ? sql`COALESCE(${conversationMembers.pinnedAt}, now())` : null })
      .where(
        and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)),
      );
  }

  async pinnedAt(conversationId: string, userId: string): Promise<Date | null> {
    const rows = await this.db
      .select({ at: conversationMembers.pinnedAt })
      .from(conversationMembers)
      .where(
        and(eq(conversationMembers.conversationId, conversationId), eq(conversationMembers.userId, userId)),
      )
      .limit(1);
    return rows[0]?.at ?? null;
  }

  async globalRole(userId: string): Promise<'user' | 'admin' | null> {
    const rows = await this.db.select({ role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
    return rows[0]?.role ?? null;
  }

  /** Which of the given ids exist as users (to validate member sets). */
  async existingUserIds(ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) return new Set();
    const rows = await this.db.select({ id: users.id }).from(users).where(inArray(users.id, ids));
    return new Set(rows.map((r) => r.id));
  }
}
