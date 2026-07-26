# M7 PLAN — Scheduled Send + Quiet Hours

Design plan (not yet built) · Date: 2026-07-25 · Owner: Nidha
Basis: extends [LOCKED_PLAN.md](LOCKED_PLAN.md) v1.2 + M6a voice messages (all shipped). Designed by a four-agent pass (backend architecture, time/DST correctness, UX, competitor dossier).

> **Thesis.** This is Grove's signature differentiator — the feature that turns "official word arrives like a letter, not a ping" from a tagline into a mechanism. Every rival treats a message as an interruption to deliver *now* and bolts on "do not disturb" as an apology for the noise. Grove inverts it: **arrival, not alert.** Scheduled send lets a sender be considerate by design; quiet hours let a recipient be unreachable without guilt. It is **fully self-contained** (no external infra — unlike calls) and **almost entirely additive** to the existing code.

> **Honesty rule (load-bearing).** Grove has no OS push, and a message is a shared conversation row with one global `seq`. So quiet hours **cannot** mean "we held your phone's buzz" or "we hid the message from one recipient." It means exactly one truthful thing: **Grove silences Grove.** The row is always written and always readable; unread still accrues via `last_read_seq`; what changes is only the recipient's *in-app interruption* (badge escalation, tab-title flash, "N new" pop/sound) and the sender's *option* to schedule for later. We never claim to have controlled the OS or withheld a message.

---

## 0. Two capabilities, two deliberately different time representations

| | Scheduled send | Quiet hours |
|---|---|---|
| Nature | A one-shot future **instant** | A **recurring daily** wall-clock rule |
| Stored as | `timestamptz` (absolute UTC instant) | `start_minute`/`end_minute` (0–1439 local) + IANA `timezone` |
| Why | An instant has one meaning forever; DST/tz can't shift it; the ticker just compares `scheduled_for <= now()` | A daily rule must track the user's wall clock across DST; storing instants would drift and need daily regeneration |

This split is the single most important correctness decision. Resolve wall-clock↔instant **once at creation** (and again only when re-evaluating quiet hours at delivery) — never on the hot tick path.

---

## 1. Data model (Drizzle, all additive)

```ts
export const scheduledStatusEnum = pgEnum('scheduled_message_status',
  ['pending','sending','sent','canceled','skipped','failed']);

export const scheduledMessages = pgTable('scheduled_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').notNull().references(()=>conversations.id, {onDelete:'cascade'}),
  senderId: uuid('sender_id').notNull().references(()=>users.id), // RESTRICT (matches messages.senderId)
  body: text('body').notNull(),                    // text-only v1; NOT NULL structurally enforces it
  clientMsgId: uuid('client_msg_id'),              // echoed at delivery so a connected sender reconciles
  scheduledFor: timestamp('scheduled_for', {withTimezone:true}).notNull(), // absolute instant → drives the ticker
  authorTz: text('author_tz').notNull(),           // IANA zone the sender chose in — for display/edit/audit
  status: scheduledStatusEnum('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  sentMessageId: uuid('sent_message_id').references(()=>messages.id, {onDelete:'set null'}),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', {withTimezone:true}).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', {withTimezone:true}).notNull().defaultNow(),
}, (t)=>({
  dueIdx: index('sched_due_idx').on(t.scheduledFor).where(sql`status = 'pending'`),  // the tick query
  bySender: index('sched_sender_idx').on(t.senderId, t.status, t.scheduledFor),      // my pending list
  byConv: index('sched_conv_idx').on(t.conversationId),
}));

export const quietHours = pgTable('quiet_hours', {
  userId: uuid('user_id').primaryKey().references(()=>users.id, {onDelete:'cascade'}), // 1:1
  enabled: boolean('enabled').notNull().default(false),
  startMinute: integer('start_minute').notNull().default(1320), // 22:00
  endMinute: integer('end_minute').notNull().default(420),      // 07:00
  timezone: varchar('timezone', {length:64}).notNull().default('UTC'),
  updatedAt: timestamp('updated_at', {withTimezone:true}).notNull().defaultNow(),
});
```

Additive touch on the **existing** `messages` table — the idempotency guard for exactly-once delivery:
```ts
scheduledMessageId: uuid('scheduled_message_id'), // NULL for normal sends
schedOnce: uniqueIndex('msg_scheduled_once_uq').on(t.scheduledMessageId).where(sql`scheduled_message_id is not null`),
```
The partial `WHERE … is not null` makes this constraint invisible to every normal send (they pass `NULL`) — the hot insert path is unchanged.

---

## 2. Delivery ticker (single-node, in-process)

New `backend/src/scheduler/`: a pure `runTick(deps)` + an interval wrapper wired in `index.ts` exactly like the WS heartbeat (`setInterval` + returned `stop()`).

- **Interval:** `SCHEDULE_TICK_MS=15000`. "Send at 9am" tolerates ±15s; keeps DB poll load trivial.
- **Atomic claim (multi-replica-safe from day one):**
  ```sql
  UPDATE scheduled_messages SET status='sending', attempts=attempts+1, updated_at=now()
  WHERE id IN (
    SELECT id FROM scheduled_messages
    WHERE status='pending' AND scheduled_for <= now()   -- DB clock = single source of truth
    ORDER BY scheduled_for LIMIT :batch
    FOR UPDATE SKIP LOCKED
  ) RETURNING *;
  ```
- **Delivery reuses the EXISTING path:** each claimed row calls `MessagesService.send(senderId, conversationId, body, [], clientMsgId, undefined, {scheduledMessageId})` → per-conversation advisory lock → insert (`seq`) → hub fan-out → unread drives off `GREATEST`. Scheduled messages inherit all of it; nothing about normal delivery changes.
- **Exactly-once (effectively):** at-least-once execution + an **idempotent insert**. A crash between the message-commit and the `status='sent'` update is closed by `msg_scheduled_once_uq`: a redelivery hits `23505`, the code looks up the already-committed message, reconciles status to `sent`, and **skips re-fanout** (no double-pop). At most one `messages` row per scheduled row, guaranteed by the DB.
- **Catch-up after downtime:** the due-query *is* the recovery path — the first tick after boot sweeps every overdue `pending` row. One boot step: reset stale `sending` rows (`updated_at < now() - SCHEDULE_STALE_SENDING_MS`, default 2 min) back to `pending`; the idempotent insert makes that retry safe.
- **Clock-jump safety:** decisions use `now()` (DB clock) + absolute comparison, never a monotonic sleep-until — a backward NTP correction never fires early; a forward jump fires overdue rows on the next tick.
- **Reentrancy:** an `isRunning` flag skips overlapping ticks; `LIMIT :batch` (default 100) drains a backlog over several ticks; `stop()` awaits the in-flight tick for clean shutdown.
- **Single-node caveat:** in-process, one per server — same posture as the in-memory hub. The claim query is *already* multi-replica-safe; the only blocker to N replicas is the existing single-node hub (Redis pub/sub, already deferred) — no ticker change needed.

### Delivery-time correctness (re-checked fresh, never trusted from schedule time)
`send()` re-reads state at delivery, so:
- **Sender removed from conversation** → `NotFoundError` → row `skipped` (`sender_not_member`), no retry.
- **Broadcast admin lost** (demoted after scheduling) → `ForbiddenError('READ_ONLY')` → `skipped` (`permission_lost`). Never delivers a now-forbidden broadcast.
- **Conversation deleted** → FK cascade removes the scheduled row; it never fires.
- Error classification: deterministic (`NotFound`/`Forbidden`) → terminal `skipped`; transient (DB/network) → back to `pending` until `attempts ≥ SCHEDULE_MAX_ATTEMPTS=5` → `failed` with `lastError`; unique-violation → `sent`.

**State machine:** `pending → sending → sent` · `pending →(cancel) canceled` · `sending →(deterministic err) skipped` · `sending →(transient) pending…→ failed` · stale `sending` →(sweep) `pending`.

---

## 3. Quiet Hours — what it honestly does (and the timezone math)

**Semantics (the honest version):**
1. Never changes what rows exist, who reads them, `seq`, or unread counts. Unread still accrues via `last_read_seq`/GREATEST.
2. **Recipient side — client-computed from the user's *own* settings** (no per-message server round-trip): while I'm inside my own window, my client **mutes interruption** for incoming messages in non-focused conversations — no favicon gold-dot escalation, no `(N) Grove` tab-title flash, no "N new ↓" auto-pop/sound. The gold-thread unread (bold + pill + bar) still accrues **silently** — nothing lost, I just see it when I look. *This is the "calm, not dead" promise, kept honestly.*
3. **Sender side — the scheduled-send bridge:** composing a **DM** to someone currently in quiet hours shows a non-blocking nudge that offers to schedule for their next quiet-end. Never a lock.

**Per-recipient deferral is explicitly rejected** — a shared row with one global `seq` and seq-ordered backfill can't exist for some members and not others without breaking history. That would be a fake semantic; we don't build it.

**Client exposure:** self-suppression needs no endpoint (client already has `GET /me/quiet-hours`). The sender nudge needs the counterpart's state, exposed **minimally**: `GET /conversations/:id` gains, for `type='direct'` only, a computed `counterpartQuietUntil: string | null` (ISO instant of their next quiet-end if currently quiet, else null). Discloses only "quiet until T" — never their window, timezone, or schedule — and only to the one DM counterpart.

**The math (timezone/DST/midnight-wrap), locked half-open `[start, end)`:**
- *Is user in quiet hours at instant T?* Convert T → local minutes-of-day in their zone via `Intl` (DST automatic — the offset used is the zone's offset *at that instant*, a total DST-safe function). Then: `start<end → m>=start && m<end`; `start>end → m>=start || m<end` (wraps midnight); `start==end → disabled`.
- *`quietUntil` (next end instant, for the nudge/pre-fill):* the earliest instant ≥ now whose local clock reads `endMinute`; roll to the next local day if today's already passed. This is the one wall→instant conversion, handled by the two-pass offset helper below.
- **DST edges:** wall→instant on a spring-forward *gap* forward-shifts into valid time; on a fall-back *overlap* takes the first occurrence — both deterministic, never throw.

**Dependency decision (resolved):** ship the **~60-line dependency-free `Intl` helpers** in `backend/src/lib/time.ts` (`getTzOffsetMs`, `localMinutesOfDay`, `localTimeToUtcInstant` with the two-pass refinement, `isWithinQuietHours`, `nextQuietHoursEnd`) — mirrored to the frontend for the "9am local → instant" conversion and display. No `luxon`/`moment` (Node 20 ships full-ICU); keeps the "single deployable, minimal surface" ethos.

---

## 4. REST API (`/api/v1/`)

New `features/scheduled/` + `features/quiet-hours/`; same `requireAuth → validate(Zod) → service → error` chain. A scheduled message is **private to its sender** until delivered — every read/mutate scoped to `senderId = req.user.id`.

- `POST /conversations/:id/scheduled-messages` — JSON (text-only) `{body 1..4000, scheduledFor (ISO w/ offset), authorTz, clientMsgId?}`. Membership + `canPost` checked up front *and* at delivery. `scheduledFor` must be `> now()+30s` and `< now()+SCHEDULE_MAX_DAYS(90)`. → `201 {scheduledMessage}`; `400 SCHEDULED_IN_PAST`/`SCHEDULED_TOO_FAR`; `403 READ_ONLY`; `404` non-member.
- `GET /scheduled-messages?conversationId=&status=` — my rows only, `ORDER BY scheduled_for`. Omit `conversationId` → global view. (`?status=pending` default.)
- `DELETE /scheduled-messages/:id` — atomic cancel gated on `status='pending' AND sender_id=me`: `204`; `404` not-owner; `409 ALREADY_RESOLVED` if the ticker already claimed it (cancel vs tick contend on the same predicate — exactly one wins).
- `GET /me/quiet-hours` → `{enabled, startMinute, endMinute, timezone}` (disabled defaults if unset).
- `PUT /me/quiet-hours` — upsert; validate minutes 0–1439, valid IANA tz, `start≠end` when enabled. `200`/`400`.
- `GET /conversations/:id` — extended: for DMs, add computed `counterpartQuietUntil`.

**Text-only v1 is a structural decision, not a shortcut.** Scheduled *attachments* would resurrect the exact orphan-staging lifecycle Grove deliberately avoided (store blob at schedule time, hold + re-verify until delivery, sweep on cancel/skip) — an orphan-blob sweeper for a pilot. `body NOT NULL` + no attachment columns enforces text-only; a future `scheduled_attachments` child table is a clean, non-compromising path.

---

## 5. Frontend UX (calm, on-brand, gold-scarcity preserved)

**Composer affordance:** an **olive clock toggle** (`icon-default`, 44×44) left of Send — *not* a split gold button (two golds violates scarcity; a caret welded to Send clutters the one iconic element). When a time is picked, **Send relabels in place to "Schedule"** (still the single gold commit) and an olive removable chip shows the time.

**Time picker** (`role="dialog"` popover, Fraunces title "Send later"): day-aware presets as olive rows — *This evening · 6:00*, *Tomorrow morning · 9:00*, *Monday morning · 9:00*, and (DM + recipient quiet) *When {name}'s back · {time}* injected at top. "Pick a time" expands in place to accessible **day + 15-min time comboboxes** (not a raw `datetime-local`), with a live `aria-live` resolved line and a past-time guard. Always a timezone footer ("Times in your zone · Pacific").

**Managing pending — three coordinated, all-olive surfaces (never the gold unread system):**
- **Scheduled shelf** between thread and composer: collapsed "2 scheduled · next Tomorrow 9:00"; expanded rows with Edit/Cancel.
- **In-thread provisional bubble** pinned at the bottom: own-fill `cream-200` but a **1px dashed border** + clock chip "Sends Tue 9:00 AM PT", **full contrast retained** (differentiation by dashed border + chip + label, never opacity/dimming — respects the cut canvas-dimming decision), no read-tick. At send time it transforms in place into a normal delivered bubble.
- **Global "Scheduled" sidebar destination** (olive clock, **olive** count — explicitly not the gold unread pill) grouping all pending across conversations.

**Quiet-hours settings modal** (avatar menu → "Focus & quiet hours"): enable toggle (olive switch), From/To time fields with an overnight helper, day chips, timezone select, a live status line ("You're in quiet hours until 9:00 AM"), and the honesty note *"Messages still arrive during quiet hours — only your notifications rest."* One gold Save.

**DM focus nudge** (slim strip above composer, `role="status"`, `aria-live="polite"`): *"🌙 Maya is in focus until 9:00 AM. Your message will wait quietly if you send now — or schedule it for when she's back."* Two olive actions (Schedule / dismiss — no gold; the gold Send is inches away). Cross-timezone line disambiguates both zones. **Never blocks Send.** DM-only. Appears once per thread-open per session.

**Signature "calm premium" touches:**
1. **The morning cluster** — messages released from quiet hours / scheduled to a morning land *together* under a Fraunces-italic **"Good morning"** olive stitch divider (the gold "New messages" motif, reskinned olive because it's gentle arrival, not urgency), greeted with *"Welcome back. 3 messages waited quietly for you."* — the antidote to a 6am badge avalanche.
2. **The "release" microinteraction** — hitting Schedule folds the text down into the shelf with the letterhead card's 8px-rise / 260ms `emphasized` easing (reduced-motion → instant). "Later" *feels* like setting something down carefully.
3. **Focus as self-care, not DND** — soft crescent/leaf glyph, "in focus / stepping back / resting" copy, a warm return greeting. Canvas never dims, gold never shifts (WCAG-safe). Protecting attention feels like a premium courtesy, not a cold utility switch.

**A11y:** full keyboard picker (roving-tabindex presets, comboboxes, calendar grid), `Esc` closes the popover preserving the draft, schedule-mode `Enter` schedules (never accidental send-now), reduced-motion disables the fold, every state carries glyph + text + shape (never color/opacity alone), all times carry a zone abbreviation, 44×44 targets.

---

## 6. Differentiation (from the dossier)
Reference products (Slack schedule-send + notification-schedule + "Notify anyway"; Gmail presets + Scheduled folder; Teams delay/quiet-hours + urgent override; Apple Focus status-sharing) all converge on a three-part honest contract: **visible status + sender-side transparency + graduated override**. Grove adopts all three, dressed in olive/cream/gold + Fraunces: schedule framed as *"deliver like a letter,"* pending shown as a truthful dashed/"sealed" state (fixes Slack's "did it send?" anxiety), quiet hours as a warm lamp/crescent, and the morning cluster as the ceremonial arrival no rival offers. **Must-not-break:** schedule lives on/next to Send; natural-language presets in local time; a single discoverable home for pending; an always-available "Deliver now — it's urgent" override; never imply a message was withheld.

---

## 7. Effort, risk, and scope
- **Effort:** ~4–6 days. ~70% reuses existing paths (send/insert/fan-out/unread, auth, membership, the WS DTO).
- **Risk:** low–medium. Self-contained (no infra). The two things to get right: the **timezone/DST math** (covered by the dep-free helpers + 5 locked test cases) and the **ticker's process isolation** (try/catch, `isRunning` guard, atomic claim).
- **Effect on M1–M6a:** additive migrations (safe defaults), delivery *reuses* (never modifies) the message path, composer changed additively; the one new runtime element is the ticker. The existing **43-test suite is the regression guard** — must stay green.
- **Config (additive, defaulted):** `SCHEDULE_TICK_MS=15000`, `SCHEDULE_MAX_DAYS=90`, `SCHEDULE_MAX_ATTEMPTS=5`, `SCHEDULE_BATCH=100`, `SCHEDULE_STALE_SENDING_MS=120000`.

## 8. The five DST/edge test cases that must pass
1. **Wrap-midnight window** 18:00→09:00: in-quiet at 23:30 & 08:59, **not** at 09:00 (half-open) — catches inverted wrap + boundary off-by-one.
2. **Spring-forward scheduled send** "2026-03-08 09:00 NY" → `13:00Z` (EDT), not `14:00Z` — catches missing DST refinement. Bonus: 02:30 (nonexistent) forward-shifts, no throw.
3. **Fall-back "until"** at 01:30 local in the repeated hour → `nextQuietHoursEnd` returns the correct `09:00` EST instant, extra hour absorbed.
4. **Sender/recipient different zones** — instant computed from the *recipient's* zone, stored once; assert `scheduled_for > now()` (the past-due-at-creation trap).
5. **Exactly-on-boundary** — at `endMin` in-quiet is false (message sends, not re-deferred); at `startMin` it's true (deferred). Catches `<` vs `<=`.

## 9. Build order
1. `lib/time.ts` helpers + unit tests (the 5 cases) — foundation, testable in isolation.
2. Schema + additive migration; `scheduled_messages`, `quiet_hours`, `messages.scheduled_message_id`.
3. `features/quiet-hours/` (GET/PUT) + `counterpartQuietUntil` on DM meta.
4. `features/scheduled/` (schedule/list/cancel) + Zod guards.
5. `scheduler/` ticker + boot recovery, wired in `index.ts`; integration tests driving `runTick` directly.
6. Frontend: time helpers mirror, composer clock + picker, scheduled shelf + provisional bubble + global view, quiet-hours modal, DM nudge, the morning cluster.
7. Re-run the full suite (must stay green) + add M7 tests; verify end-to-end (schedule due-now → tick → delivered with real seq + unread + WS frame).
