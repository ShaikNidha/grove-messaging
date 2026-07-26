# M9 PLAN — Reactions & Pinning (v2)

Design plan · v2 date: 2026-07-26 · Owner: Nidha
Basis: extends [LOCKED_PLAN.md](LOCKED_PLAN.md) + all shipped milestones (M1–M8).

> **v2 changelog — three-agent review pass.** A backend architect, a UX designer, and a competitor dossier each reviewed the v1 draft against the *actual built code*. They found five blocking front-end refactors, two correctness bugs, one accessibility failure, and independently converged on overturning two of my three key decisions. Every change below is attributed to the finding that forced it.

> **Honest framing (unchanged).** Reactions and pinning are **table-stakes parity**, not differentiators. We build them so Grove feels *complete*; the win is **taste**. The reference for restraint is **iMessage Tapbacks**, not Slack's sprawl.

---

## 0. What the review changed (the six decisions that matter)

| # | v1 said | v2 says | Why |
|---|---|---|---|
| 1 | Store the emoji glyph, key on `(message, user, emoji)` | **Store a stable short code** (`up`,`check`,…); server resolves the glyph | `❤` vs `❤️` (variation selector) and skin-tone modifiers are *different strings that render identically* — they slip past the unique index and produce duplicate chips. Also kills `DELETE …/reactions/%E2%9D%A4%EF%B8%8F`. |
| 2 | One row per user **per emoji** | **One reaction per person, replace-on-new** — unique on `(message_id, user_id)` | Both iMessage and WhatsApp work this way. Caps every message at ≤6 chips *by construction*: no wrapping, ever; each person's signal stays legible; collect-them-all is impossible. Highest taste-per-byte change available. |
| 3 | Curated six: 👍 ❤️ ✅ 😄 🙏 👀 | **👍 ✅ 👀 🙏 🎉 ❓** | My six were six *approvals* with real collision (👍≈✅≈👀; ❤️≈🙏). iMessage's six span agree/love/**disagree**/amuse/emphasize/**query**. Broadcasts are read-only, so a reaction is the *only* upward channel — and mine couldn't ask a question. ❤️ cut for a brand reason: **a saturated red heart would be the loudest pixel in Grove**, and emoji are full-colour glyphs the token system cannot control. |
| 4 | Group message-pinning restricted to owner/admin | **Any member may pin; unpin = the pinner, or owner/admin** | Overturned by *two* agents independently. The field splits by product *type*: community tools gate it (Discord/Telegram/WhatsApp), **work tools don't** (Slack: any member; Teams: anyone). Grove groups have exactly **one** owner, so 4-of-5 people couldn't pin what they all agreed on. The cap of 5 already makes spam arithmetically impossible, and `pinnedBy` (already in the schema) is the correct restraint: **attribution, not a permission wall.** |
| 5 | WS frame carries a count **delta** | **Absolute post-mutation count** + `actorId` | The hub is *deliberately lossy* (terminates backpressured sockets). That's safe for messages only because they have `seq` + REST backfill. **Reactions have neither** — a dropped delta is permanently wrong. Absolute counts self-heal. And no viewer-specific field may be in a frame at all: `encode()` runs **once** outside the fan-out loop, so `reactedByMe` would silently break that optimization. |
| 6 | My-reaction chip = `olive-100` fill | **`border-strong` ring + count weight + `aria-pressed`** | `olive-100` and `cream-200` differ by ~2% luminance on a cream canvas — **identical under deuteranopia**. This is the exact failure LOCKED_PLAN §A.5 already documents for DM bubbles ("borders are load-bearing"). Fill cannot be the differentiator. |

**Two agent disagreements, and my call:**
- **Sidebar `PINNED` header** — the dossier says drop it (WhatsApp/Telegram/Messenger all use position + hairline + glyph at low caps); UX says keep it but reuse First Light's section-header treatment for one sectioning language. **Decision: keep the header**, reusing First Light's exact treatment. Grove already has three "set aside" surfaces; a shared sectioning idiom is worth more than one saved scan-line, and it's the cheaper thing to remove later if it feels heavy.
- **The 6th slot: ❤️ (dossier) vs 🎉 (UX)** — **Decision: 🎉.** The UX chromatic argument against a red heart is brand-specific and decisive, and the letterhead card exists precisely for "we closed the round" — an announcement needs a *celebration*, and 👍 on a milestone is cold.

---

## 1. BLOCKING prerequisites (found in the real code — not part of the feature)

These must land before M9 behaviour is buildable. None were in v1.

| # | Issue | Location | Fix |
|---|---|---|---|
| **P1** | The sidebar row **is a `<button>`** — a hover pin/`⋯` control cannot nest inside it (invalid HTML; unreachable by AT). | `ConversationSidebar.tsx:64-91` | Restructure to `<div class="relative group">` wrapping the row button and the `⋯` button as **siblings**. |
| **P2** | **Jump-to-message will fight the auto-scroll.** `bottomRef.scrollIntoView({behavior:'smooth'})` fires on *every* `messages.length` change, so any arriving message yanks you off the pinned message you just jumped to. `smooth` is also not reduced-motion guarded. | `MessageThread.tsx:51-53` | Add a `jumpingTo` guard suppressing auto-scroll until the user returns to bottom; `behavior: reducedMotion ? 'auto' : 'smooth'`. |
| **P3** | Messages are non-focusable `div`s, so no keyboard path to hover actions exists. | `MessageThread.tsx:101-112` | `role="log"` on the scroll container; each message `role="article" tabIndex={-1} data-msg-id`; a roving-tabindex controller (one tab stop, not 400). |
| **P4** | **A pinned message may not be loaded.** History is `limit=30`, `before_seq`-paginated — a pin from 400 messages back cannot be scrolled to. | `messages/api.ts:31-35` | Designed not-loaded state (§5.4): fetch around the pin's `seq`, then scroll+focus; on failure expand the row in place. **Never a dead click.** |
| **P5** | **Channel flat rows don't exist** — groups render as `Bubble`, same as DMs; only broadcast gets `Letterhead`. | `MessageThread.tsx:108-110` | The three-way placement is a two-way problem today. Spec the flat-row variant as *contingent*; don't build it. |

**Also (pre-existing, not M9's doing):** a literal `gold-*` lint guard would trip on three current sites — `ConversationSidebar.tsx:33` (the legitimate gold-thread divider → needs a `.gold-thread` allowance), `ConversationSidebar.tsx:177` (`text-gold-700` on a compose ✓ → **de-gold to olive**), `MessageThread.tsx:249` (schedule-active clock → `text-olive-700` on `bg-olive-100`). And the unread pill is written as inline classes in three places, so `<UnreadPill>` must be extracted before the guard can be a classname rule.

---

## 2. Reactions — data & API

```ts
// features/reactions/reactions.constants.ts — the set lives in ONE array
export const REACTION_KEYS = ['up','check','eyes','thanks','celebrate','question'] as const;
export type ReactionKey = (typeof REACTION_KEYS)[number];
export const REACTION_GLYPH: Record<ReactionKey,string> = {
  up:'👍', check:'✅', eyes:'👀', thanks:'🙏', celebrate:'🎉', question:'❓',
};
export const REACTION_NAME: Record<ReactionKey,string> = {
  up:'Acknowledged', check:'Agreed', eyes:'Looking', thanks:'Thanks',
  celebrate:'Celebrating', question:'Question',
};
```
Meaning: acknowledge · agree/done · on it · thanks · celebrate · unclear. **Tray order is fixed forever**, identical for every user in every conversation — never frequency-sorted. Chips render in curated-set index order, never by count, so a message reads the same for everyone.

```ts
export const messageReactions = pgTable('message_reactions', {
  messageId: uuid('message_id').notNull().references(()=>messages.id,{onDelete:'cascade'}),
  userId: uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  reactionKey: varchar('reaction_key',{length:24}).notNull(),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
}, (t)=>({
  pk: primaryKey({columns:[t.messageId, t.userId]}),   // ONE reaction per person (§0.2)
}));
```
Natural composite PK — no surrogate `id`, matching the `conversation_members` precedent. `message_id` leads the PK index, so the aggregate is an **index-only scan**; a separate `(message_id)` index would be pure write amplification. **Drop it.**

**Endpoints** (`PUT`/`DELETE`, not `POST /toggle` — the verbs carry idempotency, so a retried request can't undo the user's action):
- `PUT /conversations/:id/messages/:messageId/reactions` — body `{key}`. **Upsert** (`ON CONFLICT (message_id,user_id) DO UPDATE`) → choosing another replaces mine. `204`.
- `DELETE /conversations/:id/messages/:messageId/reactions` — no `:key` segment needed (one per person). `204` **whether or not one existed** — DELETE is idempotent; 404 would break optimistic retry.
- Zod: `z.enum(REACTION_KEYS)` (free 400, TS-narrowed). **Membership → 404 first, permission second** (never leak existence).
- **The message must belong to the conversation in the path** — v1 had no such check, which is a cross-conversation write oracle. Fold it into the write: `INSERT … WHERE EXISTS (SELECT 1 FROM messages WHERE id=$1 AND conversation_id=$2)` → 0 rows affected = 404.
- **Rate limit** (v1 had none): user-keyed ~60/min. Reactions are the cheapest write in the system and trivially loopable; in a 500-member broadcast one toggle = 500 socket writes.

**Permissions:** `canReact(_type, actor) = isMember(actor)` — **any member, including in broadcasts.** Acknowledgment ≠ authorship: it creates no message, no `seq`, no unread, no notification. Put it in `permissions.ts` (not inline in the service) so the table-driven matrix test covers it; the unused `_type` makes "we considered broadcast and chose to allow it" a signature-level fact.

**Invariant to state and test:** reactions **never** notify, never affect unread, never bump list ordering — in or out of quiet hours. Otherwise Grove has invented a way for 200 people to ping one author.

**Privacy — a stated policy, not deferred scope:** in **broadcast** conversations reactions are **aggregate-only for everyone, including admins**, permanently. The moment an admin can see who ✅'d the all-hands post, ✅ becomes a compliance receipt and Grove becomes the read-receipt panopticon it's positioned against. In DMs/groups, names on hover are fine and expected. *This asymmetry is a feature.*

**DTO & aggregation.** `MessageDto` gains `reactions: {key, emoji, count, reactedByMe, reactedBy}[]` (`reactedBy` = names, capped at 8 server-side via `(array_agg(u.name ORDER BY created_at))[1:8]`). One query per page:
```sql
SELECT message_id, reaction_key, count(*)::int AS count,
       bool_or(r.user_id = :viewer) AS reacted_by_me,
       (array_agg(u.name ORDER BY r.created_at))[1:8] AS reacted_by
FROM message_reactions r JOIN users u ON u.id = r.user_id
WHERE r.message_id = ANY(:ids) GROUP BY message_id, reaction_key;
```
`count(*)::int` is **required** — without the cast `pg` returns bigint as a *string* (same reason `unread_count` is cast today).

Three integration facts v1 missed:
1. **`insert()` builds its DTO by hand** and never calls `normalize()`, so `reactions: []` must be added there too (a new message provably has none — no query). This also covers scheduled delivery.
2. **`viewerId` must be threaded** through `history()`/`backfill()` — `reactedByMe` is viewer-scoped. A breaking repo-signature change.
3. **`Promise.all` the two batch loaders** — attachments and reactions are independent; awaiting serially doubles the added latency for nothing.

Result: **3 queries per history page** regardless of page size (was 2). Constant, not per-row.

**WS — one frame, absolute count:**
```ts
| { type:'reaction-changed'; payload:{
    conversationId, messageId, key: ReactionKey,
    action:'added'|'removed'|'replaced',
    actorId: string,   // client derives reactedByMe — NO viewer field in a once-encoded frame
    count: number,     // ABSOLUTE post-mutation count → self-healing over a lossy socket
  }}
```
One frame with an `action` discriminator, mirroring `membership-changed`. Fan-out to `listMemberIds`, same as `new-message`. *Known limit, acceptable for a pilot:* absolute counts self-heal but aren't *ordered* — two very rapid toggles delivered out of order converge wrong until the next fetch. Full correctness needs a per-message version counter.

---

## 3. Pin conversation (per-user)

`conversation_members` gains `pinned_at timestamptz` (nullable) — **correct home, and for a reason v1 understated:** the grain of "user X pinned conversation Y" *is* the membership PK, and putting it there means **leaving a channel deletes the pin automatically** (a separate table would leave orphans). `ADD COLUMN` nullable is metadata-only in PG 11+ — no rewrite.

**Ordering** (v1's three keys collapse to two, provably):
```sql
ORDER BY cm.pinned_at DESC NULLS LAST, lm.seq DESC NULLS LAST, c.id
```
`NULLS LAST` already puts every unpinned row after every pinned one, so the leading boolean was redundant. **The `c.id` tie-breaker fixes a pre-existing bug:** two message-less conversations tie on `lm.seq IS NULL` and Postgres may return them in either order across fetches — UI jitter that pinning makes visible. No index needed: this query already can't index-serve its sort (`lm.seq` comes from a LATERAL), so adding sort keys widens the existing Sort node without changing the access path.

**Return `pinnedAt: string | null`, not `pinned: boolean`** — the boolean discards the ordering key, so after an optimistic pin the client couldn't locally re-sort within the pinned group.

**Endpoints:** `PUT`/`DELETE /conversations/:id/pin` → `204`, member-only (404 otherwise). Re-`PUT` must use **`SET pinned_at = COALESCE(pinned_at, now())`** — a bare `now()` makes a double-tap silently reorder the pinned group, i.e. a non-idempotent PUT.

**WS — un-cut this.** v1 dropped it; keep `conversation-pin-changed` published to `[userId]` only (the actor's own sockets), exactly mirroring how `markRead` notifies the user's other devices. Without it a two-tab user sees a permanently stale sidebar order, because nothing triggers a `['conversations']` refetch. Under 5 lines on a proven path.

---

## 4. Pin message (shared)

```ts
export const pinnedMessages = pgTable('pinned_messages', {
  messageId: uuid('message_id').primaryKey(),        // unique by definition — no separate index
  conversationId: uuid('conversation_id').notNull(),
  pinnedBy: uuid('pinned_by').notNull().references(()=>users.id),  // NO ACTION, matches messages.senderId
  reason: varchar('reason',{length:60}),             // optional — see §7.3
  pinnedAt: timestamp('pinned_at',{withTimezone:true}).notNull().defaultNow(),
}, (t)=>({ byConv: index('pin_conv_idx').on(t.conversationId, t.pinnedAt) }));
```
Plus a **composite FK** so cross-conversation inconsistency is impossible at the DB level, not just in app code:
```sql
CREATE UNIQUE INDEX msg_id_conv_uq ON messages (id, conversation_id);
ALTER TABLE pinned_messages ADD CONSTRAINT pin_msg_conv_fk
  FOREIGN KEY (message_id, conversation_id) REFERENCES messages(id, conversation_id) ON DELETE CASCADE;
```
(v1 stored both columns with *independent* FKs and enforced agreement only in app code — the shape that rots.)

**Permissions** (§0.4): direct → either member; **group → any member may pin, the pinner or owner/admin may unpin**; broadcast → admin only (matches who posts). The asymmetry is the point: pinning is cheap and reversible; unpinning someone else's is the moderation act. `canManage` stays in the code as the future override (a per-conversation `pinning: 'anyone'|'admins'` setting, defaulting to `anyone`).

**Cap = 5** (`MAX_PINS_PER_CONVERSATION`, config). **Race-free enforcement — v1 hand-waved this and it's a real TOCTOU:** `SELECT count` then `INSERT` lets two concurrent pins both pass at 4 and land at 6 (default READ COMMITTED). A single-statement `INSERT … WHERE (SELECT count(*)) < cap` **does not fix it** — the subquery reads the statement snapshot and can't see a concurrent uncommitted insert. Use the advisory-lock idiom already proven in `messages.repo.ts`, **with seed 1** (seed 0 is the message-send lock; reusing it would serialize pins against sends):
```sql
SELECT pg_advisory_xact_lock(hashtextextended($conversationId::text, 1));
```
**Check "already pinned" *before* the cap** — re-pinning an existing pin while at 5 must return **204, not 409** (PUT is idempotent; otherwise a double-tap shows a phantom "limit reached").

**Endpoints:** `PUT`/`DELETE /conversations/:id/messages/:messageId/pin` (`204` / `403` / `404` / `409 PIN_LIMIT`); `GET /conversations/:id/pins`. The pins list returns a **lightweight `PinDto`** (`messageId, seq, senderId, senderName, body, createdAt, pinnedBy, pinnedByName, reason, pinnedAt`), **not** a full `MessageDto` — attachments and reactions there are dead weight and would force `normalize()` (and the viewer-scoped reaction loader) down a second path.

**WS:** `pin-changed {conversationId, messageId, action:'pinned'|'unpinned', pinnedBy}` — no inlined DTO (once-encoded frame).

**409 is a dead end → graceful replace.** Instead of a bare "limit reached", the at-cap state is **pre-emptively disabled** (`aria-disabled` + reason on the accessible name — the pins query is already loaded, so this costs nothing), and the race case offers the current 5 with their attribution so you can unpin one right there.

---

## 5. Frontend UX

### 5.1 The gutter rule — *"Grove never covers what you said."*
Message actions live in the **margin**, never over the text. The bubble is capped at `max-w-[74%]`, so ≥26% of the column (~180px) is always free; a 3-control toolbar is ~132px → **zero overlap, always**. Own/right-aligned bubble → toolbar on its **left**; other → **right**. Aligned to the **first text line** (`items-start`), never centered. Requires moving alignment/width to a wrapper div so the bubble skin, toolbar, and chip row are siblings.

**Broadcast letterhead: no floating toolbar at all** — actions live in the card's existing footer rule, revealed on `group-hover`/`focus-within`. *A letter's actions belong at the foot of the letter.*

Toolbar: `🙂+` React · `📌` Pin (permission-gated) — 32×32 visual, **44×44 hit**, olive `icon-default`, opacity-only reveal (never `display:none`, or it leaves the tab order).

### 5.2 Chips — three cues, not a fill
| | Others' | Mine |
|---|---|---|
| Fill | `surface-raised` | `olive-100` |
| **Border (primary cue)** | 1px `border` hairline | **1px `border-strong` `#768348` (3.81:1)** |
| Count weight | `mono` 12px `text-muted` 440 | `mono` 12px `text-secondary` **600** |
| SR | `aria-pressed="false"` | `aria-pressed="true"` |

`h-6` visual with a **44×44 padded hit area**; emoji **14px** in chips, 18px in the tray; `tabular-nums` so 9→10 doesn't reflow. **"The quiet six": Grove can't tokenise an emoji's hue, so it rations its *area*** — no hover-scale, no bounce, no spring anywhere. That's why Grove's reactions read calm and Slack's read like a sticker sheet.

**Motion:** chip removal fades `fast 120ms` (reduce → instant). **Others' count changes update silently with no animation in either motion mode** — a count that animates while you read is the opposite of calm. **Never animate the numeral.**

### 5.3 Who reacted — ship in v1, and not as a tooltip
One capped name array serves **three** channels: the chip's `aria-label` (*"Agreed — Maya, Sam and 2 others, and you. Press to remove yours."*), a popover on **hover *and* focus** (WCAG 2.2 §1.4.13: dismissible, hoverable, persistent), and long-press on touch. A hover-only tooltip would be unreachable by keyboard, invisible to SR, and nonexistent on touch.

### 5.4 Pinned strip — same anatomy, different altitude
**Position confirmed** at the top of the thread, **outside** the scroll container. The semantic grammar: **reference sits at the top, where you read; pending sits at the bottom, where you write.** But *not* the identical treatment — two `olive-50` bands bracketing the canvas would frame the cream canvas in olive (the canvas *is* the brand) and make two different objects look like one repeated widget.

| | Pinned strip (top) | ScheduledShelf (bottom, unchanged) |
|---|---|---|
| Background | **`surface` `#FAF6EE`** | `olive-50` |
| Separator | `border-b border-cream-300` | `border-t border-cream-300` |

Same 40px row, same chevron, same disclosure grammar — learned once. Collapsed: `📌 2 pinned · "…"` (most recently pinned). Expanded: `<ul>`, newest first, each row = avatar · sender · 2-line clamp · **"pinned by Ada · Tue"** · Jump · Unpin. Non-text previews reuse the shipped `conversationPreview` vocabulary (`🎤 Voice message · 0:42`) — don't invent a second.

**Jump-to-message:** set `jumpingTo`, `scrollIntoView({block:'center', behavior: reduced?'auto':'smooth'})`, **move focus** (`el.focus({preventScroll:true})` — otherwise keyboard/SR users are told nothing happened), and **suppress the auto-scroll** (P2). Highlight is a **2px `--focus-ring` outline**, not a background tint — a *shape* cue, colour-blind safe, reusing an existing token. The strip collapses after a jump.

**State matrix:** Loading → strip doesn't render until pins resolve (**no skeleton** — a flickering 40px band is worse than 200ms). Empty → **hidden entirely**. Error → hidden silently; a failed pin shows an inline `role="status"` line *inside the strip*, **never a toast**. At-cap → pre-emptively disabled with the reason. Not-loaded (P4) → "Finding it…" → fetch around the pin's seq → fall back to expanding the row in place. Deleted → cascade removes it; a stale click resolves to "That message is gone."

**Permission-aware and still legible:** no `📌` and no Unpin for users who can't pin (a permanently disabled icon on every message is noise) — but the expanded strip **always shows "pinned by Ada"**, so the permission model is readable from the artifact instead of from a disabled button. `ConversationMeta` gains **`canPin: boolean`**; the client must not re-derive the matrix.

**One-time reveal:** the first time you pin in a conversation the strip appears **already expanded**, then collapses on next mount. One moment of "here's where that went," then permanent quiet — the only auto-expand in the feature.

### 5.5 Pin conversation
`PINNED` / `RECENT` section headers reusing **First Light's exact treatment** (`text-[11px] font-semibold tracking-[.14em] uppercase`) so the sidebar and the morning letter speak one sectioning language. Headers only exist **when pins exist**; never an empty labelled section. **Drop v1's per-row 📌** — redundant under a `PINNED` header, and a fourth glyph competing with the type glyph, the gold bar, and the count pill.

**Affordance: all three routes, one menu** — hover/focus `⋯` (primary; scales to future Mute/Leave, unlike a lone pin glyph), **right-click** on the row, and **`Shift+F10`/Menu key**. Requires P1. Optimistic, and **no reorder animation in either motion mode** (a row sliding under your cursor is the un-calm thing); keep focus on the moved row and announce *"Pinned to top."*

**Coexistence:** the gold unread thread is **completely unchanged** — pin is *placement*, unread is *urgency*; orthogonal dimensions, both shown. **First Light gets no Pinned section** — pinned conversations merely sort first *within* their existing group. One less thing in the letter.

### 5.6 Accessibility
Keyboard: one tab stop into the list (roving tabindex, P3); `↑/↓` between messages; `Tab`/`→` into the toolbar; **`R`** react, **`P`** pin (both suppressed whenever focus is in any text input); tray `←/→/Home/End`, `Enter` toggles+closes; `Esc` closes the topmost layer only and **never touches the composer draft**.

**Emoji are always named, never spoken as glyphs** — a chip reads "Agreed — Maya…", never "thumbs up sign, three."

**The announcement discipline (a calm decision, not just a11y):** **only my own actions announce.** Others' reactions patch in **silently** — a live-regioned reaction feed in a busy channel would make Grove *louder* for screen-reader users than for everyone else, inverting the product thesis. Announcements are polite + debounced 500ms.

**Colour-blind:** every state survives desaturation — my-reaction = border ring + weight + `aria-pressed`; pinned conversation = position + section label + menu text; pinned message = 📌 form + "{n} pinned" text; jump = outline ring. **Grayscale-screenshot the thread and sidebar as a QA gate.**

### 5.7 Microcopy
React · (tray unlabelled) · names `Acknowledged/Agreed/Looking/Thanks/Celebrating/Question` · `Pin to top`/`Unpin` · `Pin message`/`Unpin message` · `{n} pinned · "…"` · `pinned by Ada · Tue` · `Jump` · `5 pins is the limit — unpin one first.` · `Finding it…` · `That one's further back — opening it here.` · `That message is gone.` · `Couldn't save that — try again.` · `Couldn't pin that — try again.`
Voice: lowercase-calm, contractions welcome, **no exclamation marks, no "Oops", no "Successfully"**. Errors state the situation and the next move in one sentence.

---

## 6. Testing
Mirror the existing harness (`TEST_DATABASE_URL` gate, `makeUser`/`makeAdmin`, **real WebSocket connections — not a hub spy**, which is how the shipped WS suite works).

**Write these four RED first**, because each encodes a behaviour v1 would have shipped wrong:
1. **Cross-conversation oracle** — react to a message in conversation B via conversation A's path → **404**.
2. **Re-pin at cap** → **204, not 409**.
3. **Concurrency** — with 4 pinned, 3 concurrent `PUT`s via `Promise.all` → exactly one 204, two 409, `count = 5`. *Without this the advisory lock is decorative.*
4. **Re-`PUT` conversation pin** → `pinnedAt` **unchanged** (proves `COALESCE`).

Plus: one-reaction-per-person replace; viewer-scoping (`reactedByMe` true for A, false for B on the same row); DELETE-absent → 204; invalid key → 400; **broadcast member reacts → 204 while posting still → 403**; send-ack carries `reactions: []` (proves the `insert()` path); member pins in a group → 204 (the overturned permission); non-permitted unpin → 403; non-member `GET /pins` → 404; pinned-first ordering + per-user isolation; leave-conversation drops the pin; cascade (via the `db` handle — **there is no `DELETE /messages` endpoint**, so this can't be driven through the API); `conversation-pin-changed` reaches the actor's second socket and **not** another member's; determinism across two fetches (the `c.id` tie-break); keyboard-only completion of react/pin/jump; jump-with-messages-arriving; jump-to-unloaded-pin; SR silence on others' reactions; **grayscale QA gate**.

Full suite must stay green: 57 + ~35.

---

## 7. Signature "calm premium" touches
1. **The gutter** — *"Grove never covers what you said."* Every rival floats its toolbar over the message and occasionally eats a word. Grove's 74% cap means there's always clear margin, so actions sit *beside* the message. Costs nothing (the constraint already exists), instantly felt, and it becomes a design-system rule governing every future message action.
2. **The signature line** — on a broadcast letterhead, reactions gather **in the footer rule** beside the delivery meta: `✅ 12  🎉 8  🙏 3        Delivered quietly · 9:41`. An announcement gathers acknowledgments the way a document gathers signatures. This is the one place a parity feature actively **strengthens** a Tier-1 differentiator: rivals bolt chat reactions onto announcement posts and it looks like a chat message wearing a hat.
3. **Pins settle, they don't flash** — pinning does *nothing* to the message: no flash, no badge, no toast. The strip's count ticks and the new row **rises once**, reusing `.first-light-rise` (260ms `emphasized`, already reduced-motion-guarded, **zero new CSS**). The pin isn't announced to the room; it's *placed somewhere*, and you watch it land. Paired with the one-time reveal, a user's first pin teaches the whole feature without a tour.
4. **A pin may carry a reason** *(medium)* — an optional ≤60-char *why*, rendered in the strip: `📌 the final spec — Ada, Tue`. One nullable column, one input. No mainstream chat app does this; it converts pinning from a bookmark into a small **editorial act**, and it makes a cap of 5 feel generous rather than stingy because each pin visibly earns its slot.
5. **Reactions arrive in the morning digest, never as a ping** *(cheap)* — one olive line in First Light: *"Your announcement — 14 acknowledged."* Reactions become the **calm alternative to a notification**, monetizing an asset Grove already shipped. Nobody else can do this because nobody else has the digest.

---

## 8. Scope & the honest seam
**Effort:** ~4–6 days including the P1–P4 prerequisites (which are real front-end refactors, not feature work).

**If M9 must shrink, the seam is message-pinning.** It is the *only* piece carrying a permission matrix, a cap, a concurrency hazard, a new table, a new GET endpoint, a new WS frame, and P2/P4 — roughly 60% of the cost and the large majority of the risk, for the feature users touch least. **Reactions** (one table, one batch loader, one frame) and **conversation-pin** (one nullable column, two ORDER BY keys, two endpoints) are each nearly free and are the two people use daily. Cut message-pinning to M10 before cutting the rate limit, the advisory lock, or the absolute-count frame — those are correctness, not polish.

**Build order:** P1–P4 prerequisites → schema + migration → reactions (repo/endpoints/WS + tests) → conversation-pin → message-pin → frontend (gutter toolbar, chips, tray, strip, sidebar sections) → verify full suite + grayscale gate.
