# M8 PLAN — First Light (Morning Digest / Catch-up)

Design plan · Date: 2026-07-25 · Owner: Nidha
Basis: extends [LOCKED_PLAN.md](LOCKED_PLAN.md) Part A/D + [M7](M7_SCHEDULED_SEND_AND_QUIET_HOURS_PLAN.md) §5/§7 (quiet hours). Designed by a three-agent pass (UX, competitor dossier, frontend architecture).

> **Thesis.** Quiet hours is the promise ("Grove silences Grove"); **First Light is the payoff made visible.** When you return — after quiet hours, after a night away — everything that waited is handed to you *composed, as a morning letter*, not spilled as a badge avalanche. It is the ceremonial counterpart to the broadcast letterhead: the letterhead is *official word arriving*; First Light is *you arriving to find it waited politely.*

> **The two decisions that make it work.** (1) Frame it as a **dated "edition,"** not a modal — generated fresh on open is *expected* for an edition, and an edition is *finite* (you finish it). (2) **The count that de-escalates:** every rival renders a return as an angry red total demanding triage; First Light reframes the *same number* as patience — *"3 messages waited quietly for you"* — evidence the tool protected your attention, not proof you're behind. That copy inversion is the emotional core.

> **Cost/risk.** Frontend-only, **zero backend, zero migration**, ~1–1.5 days. Computed entirely from the existing `GET /conversations` cache + `GET /me/quiet-hours` + the M7 `lib/time.ts` helpers. Cannot affect any built feature.

---

## 1. The surface — hybrid, one component, two modes
A single `<FirstLight mode="overlay" | "panel">`:
- **Overlay** = the once-per-morning **auto-arrival ceremony** (centered letter on an olive scrim, focus-trapped). It earns a modal because it's a once-per-morning *event*, not a recurring interruption.
- **Panel** = the **on-demand** mode, opened any time from a **"Catch up"** affordance — so the digest is never trapped in a moment you can miss (symmetry of effort). Identical content; only chrome differs.

**Anatomy (the letter):** `surface-raised`, `lg` radius, `e2`; the letterhead-family **olive-600 top rule** + the single gold **"first-light horizon"** hairline (§4) + an olive **sunrise seal** (the First Light counterpart to the broadcast megaphone). Fraunces greeting (`display`), Inter waited-line (`text-secondary`), meta-caps section labels, footer with two **olive** actions (`Mark all as read`, `Start reading`). Max-width ~520px; mobile = bottom sheet.

## 2. Trigger logic — the "digest epoch" (anti-"every-reload")
Auto-present is gated on a monotonic **epoch boundary**, not on "has unread":
```
epoch = quietHours.enabled ? instant of the most-recent quiet-hours END (lib/time.ts, rolled back to last past end)
                           : start-of-local-day, advanced only after a session gap ≥ FIRSTLIGHT_GAP_HOURS (6h)
```
- Persist `grove.firstlight.lastShownEpoch` in **localStorage, per-account-keyed** (survives reloads/restarts within the day; `sessionStorage` would re-pop in a new tab).
- **Auto-present iff:** `currentEpoch > lastShownEpoch` **AND** waited-unread clears the threshold **AND** first eligible open this session **AND** no manual Catch-up opened this session.
- **On present or dismiss:** write `lastShownEpoch = currentEpoch`. A reload the same morning now fails `currentEpoch > lastShownEpoch` → silent. **This is the fix for "shows every reload."**
- **Threshold** (don't nag for one message): auto-overlay only when waited-unread spans **≥ 2 conversations OR ≥ 3 messages** (`FIRSTLIGHT_MIN_CONVERSATIONS=2`, `FIRSTLIGHT_MIN_MESSAGES=3`); below that the sidebar gold thread already tells the story. On-demand opens for *any* amount incl. the empty state.
- **WebSocket safety:** an in-memory `evaluatedThisSession` latch means `new-message`/`unread-update` cache patches keep the open list fresh but **never call `open()`** — a message at 11am can't launch the overlay.
- **First-ever login is not a trigger** — seed `lastShownEpoch = now` on first run (nothing "waited").
- **Cross-tab:** the `storage` event shares the epoch write so a second tab stands down.

**"Morning" detection** (`isMorningArrival(quiet, now)`, tz-correct via the M7 helpers): with quiet hours, morning = the first ~2h after the window ends (`sinceEnd < 120min`); without, civil morning `[05:00, 11:00)`. Drives both auto-open eligibility and the greeting variant.

**Trigger state matrix (→ acceptance criteria):** Loading → wait for the query to settle, never flash against empty data. **Error → suppress auto-trigger entirely** (a broken digest is worse than none; Catch-up still opens to a calm retry). Empty → no auto-overlay. Success → present once, write epoch. Edge → two tabs, tz change mid-session (recompute epoch at open), quiet toggled off while open (letter stays).

## 3. Content & grouping
Row: olive-tint avatar · name · **count** ("3 new") · **preview** (`conversationPreview`, already voice/attachment-aware — `🎤 Voice · 0:12`, `📎 2 files` — no byte fetch) · **waited-time** ("since 6:12 AM" / "since last night") · **gold count pill**.
- **Ordering: recency** (`lastSeq DESC`), matching the sidebar. Volume-ranking reads as a leaderboard — anti-calm.
- **Broadcasts elevated — "FROM THE GROVE"** section above conversations, regardless of recency, each a **letterhead mini-card** (olive top-rule, megaphone seal, Fraunces heading) — the digest *previews the ceremony*. The most on-brand grouping decision.
- **Cap:** at most `MAX_ROWS=10` rows (top by recency) + a quiet "+K more" footer that closes to the sidebar. Header numeral shows true total, capped `"99+"`.
- **Empty state:** Fraunces "You're all caught up." / "Enjoy the quiet." — olive seal, no rows, no gold.
- **Actions:** row → jump-to-conversation (opens thread, which marks read via existing `useMarkRead`, and dismisses); **Mark all as read** (olive ghost, deliberately understated — no dark-pattern nudge to nuke unread) loops `POST /conversations/:id/read` at each conv's `lastSeq` with optimistic cache zeroing; **Start reading** closes and focuses the top conversation.

## 4. Gold budget & accessibility
**Gold budget inside the letter (must not multiply gold):** (1) the unread **count pills** (the canonical unread token — legitimate), and (2) the **one first-light horizon hairline** in the header. Nothing else — olive seal, olive labels, olive actions. Per Part D's "≤ one gold element per viewport region," the horizon is in the header region and pills in the list region, so the budget holds. The **Catch-up affordance uses an olive count, not a gold pill** (mirrors M7's Scheduled-destination rule). **Lint guard:** add `.first-light-horizon` to the `gold-*` allowlist — the only guard change.

**a11y:** reuse a **Radix Dialog** (already in the stack, matches `QuietHoursModal`) for focus-trap + `Esc` + scroll-lock + `aria-modal`; `role="dialog"`, `aria-labelledby` → the Fraunces greeting. `Esc` restores focus to the Catch-up trigger and never touches a composer draft. Rows are a semantic list, each `aria-label="{name}, {count} new, {preview}, waited since {time}"`. A visually-hidden **summary sentence** is the dialog's first content: *"First light. Seven messages waited quietly across three conversations while you were away."* **No `aria-live`** (user-invoked, not a live region). Count never hue-only (bold + numeral + pill). Reduced-motion disables the horizon draw + letter-rise (static equivalents remain). Targets ≥ 44×44; panel mode has no trap.

## 5. Signature "calm premium" touches
1. **The first-light horizon.** On open, a single warm gold hairline *draws* left-to-right across the header rule like dawn breaking — the one place in Grove where gold behaves as *light*, not accent. Names the feature; is the header's entire gold budget. (Reduced-motion → simply present.)
2. **The count that de-escalates** — "waited quietly for you" turns the number into evidence of protection, not a debt. The emotional core.
3. **Arrives like a letter, settles like one** — enters with the broadcast letterhead's 8px-rise / 260ms `emphasized` easing (a *delivery*, slower than a chat message); on close it settles and what remains is the sidebar **gold thread** — the same "follow the gold thread" metaphor, no new one spent. No sound (silence is the point; keeps faith with anyone still in quiet hours elsewhere).

## 6. Microcopy (Grove voice)
Greeting: "Good morning, {name}." (morning/quiet-ended) · "Welcome back, {name}." (afternoon/day-gap) · "Good evening, {name}." Waited-line: "{n} messages waited quietly while you rested." (quiet) · "{n} messages arrived while you were away." (day-gap) · "Here's what came in overnight." Headers: "FROM THE GROVE" · "CONVERSATIONS". Empty: "You're all caught up." / "Enjoy the quiet." Actions: "Start reading" · "Mark all as read" · "Catch up" · "Esc to close". Only *Mark all as read* changes state; closing is free/reversible (unread untouched) — no confirm, no shaming.

## 7. Deferred (designed, not built in v1)
- **In-stream "Good morning" olive divider** — the per-thread expression (olive stitch node + Fraunces-italic "Welcome back. N waited quietly for you", at the `last_read_seq` boundary; **replaces** the gold "New messages" divider only when the *entire* unread run is a waited cluster, so gold never doubles). **Deferred** to avoid shipping a second, subtly-different divider alongside M7's motif before the overlay proves out. When built: do it exactly (add `lastReadSeq` to the conversation-list row — one trivial field on the existing lateral query, no new endpoint — rather than the fragile tail-count approximation).
- **"Caught up" full-bleed reward scene** (sunrise-over-grove illustration, "You're caught up. The day is yours.") — the empty-state line covers v1; the illustration is a cheap future flourish.
- **One-line "editor's note" summary** — needs summarization (LLM or rules); out of scope.

## 8. Module structure & config (frontend-only)
```
features/first-light/
  morning.ts        isMorningArrival(quiet, now)          — pure, tz-aware
  greeting.ts       greeting() + waitedLine()             — exists; reuse morning.ts
  epoch.ts          currentEpoch(quiet, now) + localStorage lastShownEpoch (per-account)
  useFirstLight.ts  trigger state machine → { open, digest, present, dismiss, reopen }
  useMarkAllRead.ts loops the existing per-conversation read endpoint + optimistic zero
  FirstLight.tsx    overlay/panel letter (Radix Dialog, a11y, reduced-motion, MAX_ROWS)
  CatchUpButton.tsx sidebar entry point (olive count)
```
Wire in `App.tsx` as a sibling overlay next to `QuietHoursModal` (never wraps the shell → can't block the app); add `CatchUpButton` near the sidebar header. **Config (defaulted):** `FIRSTLIGHT_GAP_HOURS=6`, `FIRSTLIGHT_MIN_CONVERSATIONS=2`, `FIRSTLIGHT_MIN_MESSAGES=3`. Lazy-load the overlay (`lazy()` + `Suspense`) so it stays off the initial JS budget.

## 9. Acceptance criteria
Auto-appears once on the first qualifying morning return with ≥ threshold unread; **a reload the same morning does NOT re-show it**; a mid-day message never launches it; Catch-up opens the panel any time; rows jump to the conversation and clear the badge; Mark-all-read retracts the whole gold thread; empty state is calm; error suppresses auto-trigger; full keyboard + Esc + reduced-motion; gold budget holds (pills + horizon only). Frontend build + the existing 57-test suite stay green.
