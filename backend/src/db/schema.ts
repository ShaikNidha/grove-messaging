import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const roleEnum = pgEnum('user_role', ['user', 'admin']);
export const convTypeEnum = pgEnum('conversation_type', ['direct', 'group', 'broadcast']);
export const memberRoleEnum = pgEnum('member_role', ['member', 'owner']);

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: varchar('name', { length: 120 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    role: roleEnum('role').notNull().default('user'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Case-insensitive uniqueness: A@x.com and a@x.com are ONE account.
  (t) => ({ emailUq: uniqueIndex('users_email_uq').on(sql`lower(${t.email})`) }),
);

export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: convTypeEnum('type').notNull(),
    name: varchar('name', { length: 120 }), // nullable for direct
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id), // RESTRICT: no user-deletion path in v1
    directKey: text('direct_key'), // 'minUuid:maxUuid' for direct; NULL otherwise
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Race-proof create-or-reuse for direct threads (§4.2).
  (t) => ({
    directKeyUq: uniqueIndex('conv_direct_key_uq')
      .on(t.directKey)
      .where(sql`direct_key is not null`),
  }),
);

export const conversationMembers = pgTable(
  'conversation_members',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    role: memberRoleEnum('role').notNull().default('member'),
    lastReadSeq: bigint('last_read_seq', { mode: 'number' }).notNull().default(0),
    // M9: per-user conversation pin. On the membership row (not a separate table) because the
    // grain IS (conversation, user) — and leaving a conversation then deletes the pin for free.
    pinnedAt: timestamp('pinned_at', { withTimezone: true }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.conversationId, t.userId] }),
    byUser: index('cm_user_idx').on(t.userId),
  }),
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    body: text('body'), // nullable if attachment-only
    seq: bigserial('seq', { mode: 'number' }).notNull(), // globally monotonic (already unique)
    // M7: links a delivered message back to its scheduled row; NULL for normal sends.
    scheduledMessageId: uuid('scheduled_message_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    // The one index: history pagination, backfill, and unread counts.
    convSeq: index('msg_conv_seq_idx').on(t.conversationId, t.seq),
    // At-most-one message per scheduled row (idempotent redelivery guard). Partial → invisible to normal sends.
    schedOnce: uniqueIndex('msg_scheduled_once_uq')
      .on(t.scheduledMessageId)
      .where(sql`scheduled_message_id is not null`),
  }),
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(), // sha-256 hex, never plaintext
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => ({
    byHash: uniqueIndex('rt_hash_idx').on(t.tokenHash),
    byUser: index('rt_user_idx').on(t.userId),
  }),
);

export const attachments = pgTable(
  'attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    storageKey: varchar('storage_key', { length: 255 }).notNull(), // opaque, server-generated
    originalFileName: varchar('original_file_name', { length: 255 }).notNull(), // sanitized, display only
    mimeType: varchar('mime_type', { length: 100 }).notNull(), // server-verified value
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    // Voice-message metadata (M6a); nullable + additive so non-audio attachments are unaffected.
    durationMs: integer('duration_ms'), // display only; client-supplied, validated/clamped
    waveformPeaks: jsonb('waveform_peaks').$type<number[]>(), // <=128 ints 0..255; nullable
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    storageKeyUq: uniqueIndex('att_storage_key_uq').on(t.storageKey),
    byMessage: index('att_msg_idx').on(t.messageId),
  }),
);

/**
 * Admin invites (extends the §3 floor). An authenticated admin creates an `admin` user row
 * plus a one-time, expiring, hashed set-password token; the invitee redeems it to set a password.
 * This is the only way (besides the CLI seed) an admin account becomes usable.
 */
export const adminInvites = pgTable(
  'admin_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull(), // sha-256 hex
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
  },
  (t) => ({ byHash: uniqueIndex('ai_hash_idx').on(t.tokenHash) }),
);

/**
 * M9 — Message reactions. Keyed on a stable short code (never the emoji glyph).
 * Composite PK on (message_id, user_id) enforces ONE reaction per person, replace-on-new —
 * so a message can never show more than the six curated chips, by construction.
 * message_id leads the PK index, so the page aggregate is an index-only scan (no extra index).
 */
export const messageReactions = pgTable(
  'message_reactions',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reactionKey: varchar('reaction_key', { length: 24 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.messageId, t.userId] }) }),
);

/** M7 — Scheduled send. A future-instant message queued for delivery through the normal send path. */
export const scheduledStatusEnum = pgEnum('scheduled_message_status', [
  'pending',
  'sending',
  'sent',
  'canceled',
  'skipped',
  'failed',
]);

export const scheduledMessages = pgTable(
  'scheduled_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id), // RESTRICT — matches messages.senderId
    body: text('body').notNull(), // text-only v1
    clientMsgId: uuid('client_msg_id'),
    scheduledFor: timestamp('scheduled_for', { withTimezone: true }).notNull(), // absolute instant
    authorTz: text('author_tz').notNull(), // IANA zone chosen in — display/edit/audit
    status: scheduledStatusEnum('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    sentMessageId: uuid('sent_message_id').references(() => messages.id, { onDelete: 'set null' }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => ({
    dueIdx: index('sched_due_idx').on(t.scheduledFor).where(sql`status = 'pending'`),
    bySender: index('sched_sender_idx').on(t.senderId, t.status, t.scheduledFor),
    byConv: index('sched_conv_idx').on(t.conversationId),
  }),
);

/** M7 — Quiet hours. A recurring daily wall-clock window per user (minutes-of-day + IANA tz). */
export const quietHours = pgTable('quiet_hours', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  enabled: boolean('enabled').notNull().default(false),
  startMinute: integer('start_minute').notNull().default(1320), // 22:00
  endMinute: integer('end_minute').notNull().default(420), // 07:00
  timezone: varchar('timezone', { length: 64 }).notNull().default('UTC'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type RefreshToken = typeof refreshTokens.$inferSelect;
export type ScheduledMessage = typeof scheduledMessages.$inferSelect;
export type QuietHoursRow = typeof quietHours.$inferSelect;
