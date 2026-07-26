# M6 PLAN — Voice Messages & Audio/Video Calls (v2)

Design plan (not yet built) · v2 date: 2026-07-24 · Owner: Nidha
Basis: extends [LOCKED_PLAN.md](LOCKED_PLAN.md) v1.2 (Grove pilot, all five milestones built & verified).

> **v2 changelog — four-agent design pass.** A WebRTC architect, a voice-message/media designer, a TURN-infrastructure engineer, and a competitor-UX dossier reviewed and rebuilt the v1 draft. Biggest changes: (1) **calls split control-plane (REST) from negotiation-plane (WebSocket)** — the whole lifecycle is no longer dumped on the socket; (2) the `calls` table is **not optional** and a call appears in the thread as a `messages` row (`kind='call'`) so it reuses the existing seq/unread machinery; (3) glare/busy solved with a **partial unique index** mirroring the `direct_key` idiom; (4) voice messages use **tap-to-toggle recording + a custom olive/gold player + real waveform peaks captured at record time**; (5) self-hosted **coturn** confirmed as the self-contained TURN path, with the honest limits spelled out. Detailed sub-designs from each agent underpin every section below.

> **TL;DR recommendation (unchanged, reinforced).** Ship smallest-first in independent phases: **M6a Voice messages** (~3 days, self-contained, low risk) → **M6b 1:1 calls** (~1.5–2.5 weeks, needs coturn + explicit sign-off that "self-contained" now includes running a TURN server) → **M6c Group calls** (a separate project; adopt LiveKit, don't build an SFU). Build M6a now; decide on TURN before M6b.

---

## 0. The three phases are genuinely different (unchanged)

| Phase | What it is | Server in media path? | New infrastructure | Effort |
|---|---|---|---|---|
| **M6a Voice messages** | Async recorded audio clip, sent like an attachment | No (stored file) | None | ~3 days |
| **M6b 1:1 calls** | Live P2P audio/video | No (signaling relay only; TURN only when P2P fails) | **coturn** (self-hosted TURN) | 1.5–2.5 weeks |
| **M6c Group calls** | Live multi-party | **Yes** (media server) | **SFU** (LiveKit) | 3–6 weeks, separate project |

---

# M6a — Voice Messages

**Locked thesis:** a voice message is an **attachment type** riding the M5 pipeline (multipart send → magic-byte verify → opaque key → membership-checked stream → auth-gated blob LRU) with **zero new endpoints**. That reuse is why it's ~3 days.

## Scope decisions (locked)
- **Tap-to-toggle** recording (not press-and-hold) — correct for a desktop web app and for keyboard/motor accessibility (WCAG 2.2 §2.5.7); press-and-hold optional later.
- **Exactly one audio file + optional text caption**, no other files in the same message (keeps rendering + the audio-vs-video heuristic clean; the caption is the accessibility/search hook).
- **Custom olive/gold player from day one** — native `<audio controls>` renders browser-grey chrome that breaks the cream/olive system and the letterhead card.
- **Real waveform peaks captured at record time** (promoted from "stretch") — one `AnalyserNode` powers the live recording viz *and* the stored scrubber; no post-decode pass.
- **Caps:** 5:00 max (auto-stop → preview), `audioBitsPerSecond: 32000` mono (~1.2 MB for 5 min).

## Recording UX (four inline states)
Composer gains a quiet **olive ghost mic button** left of the golden-dazzle Send (never gold — scarcity rule). Feature-detect `MediaRecorder`; if absent, hide the button (graceful degrade).
1. **Idle** → text + `+` + mic + Send.
2. **Recording** → cancel · pulsing terracotta dot + live timer (from `performance.now()` deltas, throttle-proof) + live scrolling olive waveform · stop.
3. **Preview** → re-record · custom player (static peaks + play + duration) · **gold Send** (the only gold element).
4. **Sending/failed** → optimistic bubble plays from the local blob; failure → inline retry via the existing `clientMsgId` path.

Cross-browser capture: pick the first supported of `audio/webm;codecs=opus` (Chrome/Edge/FF) → `audio/ogg;codecs=opus` → `audio/mp4` (Safari/AAC). Always release the mic (`track.stop()`) on stop/cancel; salvage on `track.onended` (device revoked). Filenames are display-only (`voice-message.webm/.m4a/.ogg`).

## Playback UX — `VoicePlayer` component
`[▶/⏸ olive]  [waveform: unplayed olive-300 · played gold-600]  0:12  [1×/1.5×/2×]`, over a hidden `<audio>` sourced from the auth-gated blob URL. Seek by click/drag **and** keyboard (`←/→ ±5s`, `Space`), `role="slider"`. Renders in both the DM bubble and inside the broadcast **letterhead card** ("Voice announcement", admin-only-post unchanged). Conversation list shows **"🎤 Voice message · 0:12"** from metadata — no audio fetch (color-blind safe: emoji + text).

> **Gold-scarcity guard exception (must action):** the played-portion `gold-600` scrubber trips Part D's Tailwind lint guard (`gold-*` disallowed outside `btn-gold`/`unread-*`/`.broadcast-seal`). Either extend the allowlist to `.voice-*` (reviewed exception) **or** make played bars `olive-600` and drop gold from the player. Decide at build.

## Backend (zero new endpoints)
- **MIME allowlist adds** `audio/webm` **and** `video/webm` (a `file-type` sniff of audio-only WebM reports `video/webm` — must accept), `audio/ogg`, `audio/mp4`, optionally `audio/mpeg`. Persist the **sniffed** MIME (client type ignored — M5 rule).
- **Audio-vs-video resolution:** derive `isVoice = duration_ms IS NOT NULL AND mime ∈ {audio/*, video/webm}`. Grove has no other audio/video attachment source in v1, so this is unambiguous. **Flag `video/webm` admission for owner sign-off** (a real video would pass gates and render as "voice"), exactly as M5 flags `text/csv`.
- **Additive migration:** `attachments.duration_ms integer` (nullable) + `attachments.waveform_peaks jsonb` (≤128 ints 0–255, nullable). Both nullable → player degrades gracefully when absent. Upload service branches: image → `sharp` thumb; audio → duration + peaks, skip `sharp`.
- **Send** reuses the multipart route; add two optional, **server-validated/clamped** form fields (`durationMs`, `waveform` JSON). Reject a voice send carrying extra file parts. Store/download/WS-DTO/optimistic/cascade-cleanup all unchanged.

## Deferred (noted): transcription
Out of scope — needs a model/service that crosses the self-contained boundary. **Accessibility gap:** a voice-only clip is inaccessible to deaf/HoH users; the **optional text caption mitigates now**; a `transcript` column + async job is designed-for, not built.

## M6a acceptance criteria & tests
Record→preview→send plays for the recipient; webm/ogg/mp4 all round-trip playable; list shows duration with no audio fetch; `duration_ms`+`waveform_peaks` in the REST ack + `new-message` frame; M5 security reused (non-member 404, oversize 413, spoofed-audio 415 persisting nothing, cascade blob delete); mic-denied shows inline terracotta message; full keyboard + reduced-motion path; empty/too-short blocked; voice-with-extra-files rejected. Tests mirror §B.8 (unit allowlist/clamp/`isVoice` truth-table; supertest round-trip + rejections; Playwright with `--use-file-for-fake-audio-capture`).

---

# M6b — 1:1 Audio/Video Calls

**Locked thesis:** the server **never sees media** — it is a signaling relay. Media is P2P (SRTP/DTLS-encrypted), TURN-relayed only when direct fails.

## B.1 The architecture decision: two planes, not one socket firehose
The v1 draft put the entire lifecycle on the WebSocket as client→server frames. **Revised:** split by nature of the traffic.

| Plane | Transport | Frames | Why |
|---|---|---|---|
| **Control** (stateful, human-paced, writes rows) | **REST** `/api/v1/calls*` | invite, accept, reject, cancel, end | Reuses `requireAuth` → `validate(Zod)` → `rateLimit` → membership + `type==='direct'` check + role-freshness; each is a `calls` row transition; idempotent; same `403/404/409/429` error model. |
| **Negotiation** (ephemeral, high-frequency, device-to-device) | **WS** | `call:sdp`, `call:ice` (both directions) | Trickle ICE bursts many tiny frames to **one specific device**; never touches the DB. |
| **Push** (server→client, existing hub) | **WS** | `call:ring`, `call:accepted/rejected/canceled/ended`, `connected` | The hub already exists to push server→client. |

This confines the **new inbound socket surface to exactly two frame types** (`call:sdp`, `call:ice`), preserving the "socket is not a message write-path" property from §B.5.

**Hub extension — device-targeted routing.** Today the hub fans out by `userId` to all sockets. Post-accept, SDP/ICE must reach the one winning device:
- On socket open, assign `connectionId = uuid`, emit `{t:'connected', connectionId}`; keep `Map<connectionId, WebSocket>` beside the existing `Map<userId, Set>`.
- REST control calls carry the initiating device's `connectionId`; the server verifies it's a live socket owned by that user and binds it into an in-memory **call routing table** `Map<callId, {callerConn, calleeConn, userIds, status, timers}>` (in-memory = consistent with the locked single-node design).
- `call:ring` fans out by `userId` (no device chosen yet); everything after `accept` is routed `connectionId → connectionId`.

## B.2 REST control endpoints (`/api/v1/calls`)
All `requireAuth` + Zod; all re-check direct-conversation membership (404 for non-members, no existence oracle).
- `POST /calls {conversationId, media:'audio'|'video', connectionId}` → `201 {callId, media, iceServers, ttl}`. Inserts `calls(status='ringing')`, binds caller conn, emits `call:ring` to callee's sockets, arms a **server ring-TTL (40s)**. Errors: `409 CALL_ACTIVE` (glare), `409 CALLEE_BUSY`, `429`. Fast path: callee has 0 sockets → `status='missed', endReason='offline'`, `200 {status:'unavailable'}` (no 40s ring).
- `POST /calls/:id/accept {connectionId}` → `200 {iceServers, ttl}`. `ringing→connecting`, binds callee conn, emits `call:accepted` to caller, `call:canceled{reason:'answered-elsewhere'}` to the callee's other devices, arms **connect-TTL (15s)**.
- `POST /calls/:id/reject {reason?}` · `POST /calls/:id/cancel` · `POST /calls/:id/end {reason?}` → state transitions + targeted push + call-summary message (§B.6).
- `GET /rtc/ice` → short-lived ICE credentials (§B.5).

## B.3 WebSocket negotiation frames + inbound authorization (the security crux)
The hub's `message` handler (today: `pong` only) gains a **bounded** path for the two new frames:
1. **Size guard before parse** (>64 KB rejected; SDP is the only large frame, a candidate <4 KB).
2. **Type allowlist** — only `call:sdp`/`call:ice`; any other `t` (incl. attempts to inject `new-message`) is dropped — the socket never becomes a message write-path.
3. **Per-frame participant authz** — `callId` must be in the routing table, this socket's `connectionId` must be `callerConn`/`calleeConn`, and `status ∈ {connecting, active}`; else **ignore silently**. No DB hit on the hot path (binding already proved membership at REST time; the routing table is the capability).
4. **Relay verbatim** to the peer conn (server never parses SDP/candidate contents).
5. **Rate limit** (new surface): per-socket token bucket ~30 fps sustained / 60 burst; per-call caps ≤200 candidates, ≤4 SDP frames; overflow drops, sustained abuse closes `4429`.

## B.4 State machine + timeouts + glare
```
CALLER: idle → inviting → ringing_out → connecting → active ⇄ reconnecting → ended
CALLEE: idle →            ringing_in  → connecting → active ⇄ reconnecting → ended
```
Key transitions: local media acquired **during ringing** (self-preview + permission pre-warm); client no-answer 35s, **server-authoritative** ring-TTL 40s + connect-TTL 15s (a crashed caller can never leave a call ringing forever); `active` ICE `disconnected/failed` → `reconnecting` → ICE restart, 20s recover-TTL → else `connection-lost`. Every terminal path runs teardown in a `finally`.

- **Multi-device:** `call:ring` to all callee sockets; first `accept` binds `calleeConn` and cancels the others; a late second `accept` → `409 NOT_RINGING`.
- **Busy:** callee already in another live call → `409 CALLEE_BUSY`.
- **Glare (both dial at once):** a **partial unique index** enforces one live call per conversation —
  ```sql
  CREATE UNIQUE INDEX calls_active_uq ON calls (conversation_id)
    WHERE status IN ('ringing','connecting','active');
  ```
  Both `INSERT`; one wins, the loser catches the unique violation → `409 CALL_ACTIVE {winningCallId}` and auto-transitions to `ringing_in` for that call (dedupe on `callId`). Mirrors the locked `direct_key` create-or-reuse idiom — deterministic, server-side.

## B.5 ICE/STUN/TURN — `GET /api/v1/rtc/ice` + coturn (self-hosted)
Endpoint (`requireAuth`) mints **ephemeral HMAC credentials** using coturn's `use-auth-secret` scheme — no stored TURN users, no DB, coturn validates from the shared secret + clock:
- `username = "<unixExpiry>:<userId>"`, `credential = base64(HMAC-SHA1(TURN_AUTH_SECRET, username))`, TTL **300s**.
- Returns STUN (always, free, handles most calls) + TURN over `udp`, `tcp`, and **`turns:` on TLS/443** (the path that punches locked-down corporate/mobile firewalls).
- Client fetches **immediately before** each `RTCPeerConnection` **and before each ICE restart** (5-min TTL outlives by a long call). Caller may use the `iceServers` inlined in the `POST /calls` 201 to save a round-trip.

**coturn as a Docker Compose service** (`network_mode: host` — the relay uses a wide UDP port range that Docker's NAT publishing mangles; narrow it to ~`49160–49300`), `use-auth-secret`, TLS on 5349/443, `external-ip` when behind cloud NAT, hardening (`denied-peer-ip` for RFC1918/loopback to prevent SSRF/open-relay, `total-quota`, `user-quota`, `no-cli`, `no-tlsv1/1_1`). New env: `TURN_HOST`, `TURN_AUTH_SECRET` (never client/committed), `STUN_URLS`, `TURN_TTL_SECONDS=300`.

**The hard facts (from the infra design):**
- ~**15–25% of cross-network 1:1 calls need TURN** (symmetric NAT / CGNAT mobile / UDP-blocked corporate) and **fail silently without it** — so STUN-only is a *demo* posture, not a product one.
- A laptop `docker compose up` **cannot relay across the internet** (no reachable public IP) — fine for same-LAN, which is the lowest-risk pilot target.
- **Self-contained is preserved only when coturn is reachable by both peers.** LAN/office: works, no public IP needed. Internet users: coturn must move to a **cloud VM with a public IP + TLS/443 + open relay range** — the *only* thing that changes is where coturn runs, not the app code.
- Bandwidth at pilot scale (~50 users, ~20% relayed) ≈ **~25 GB/month** — trivial on self-hosted; the real decision is the boundary, not cost.

**Managed TURN** (Cloudflare cheapest ~$0.05/GB, Twilio/Metered ~$0.40/GB) is trivial to wire but puts a third party in the media path → **breaks self-contained**; use only with explicit sign-off. Recommendation matrix: local-dev = STUN-only (same code path); **office-LAN pilot = self-hosted coturn (recommended now)**; internet pilot = coturn on a cloud VM or a signed-off managed provider.

## B.6 The `calls` table + how a call appears in the thread (the seq/unread resolution)
**Not optional.** The `calls` table is the live-state source of truth; at a terminal state the server inserts **one `messages` row (`kind='call'`) through the existing locked insert path** — so it gets a correctly-ordered `seq` under the per-conversation advisory lock, fans out via `new-message`, paginates, backfills, and drives unread, reusing *all* existing delivery code.

```ts
// additive migrations
export const callMediaEnum  = pgEnum('call_media',  ['audio','video']);
export const callStatusEnum = pgEnum('call_status', ['ringing','connecting','active',
                                                     'completed','missed','rejected','canceled','failed']);
export const msgKindEnum    = pgEnum('msg_kind',    ['text','call']); // discriminator on messages

export const calls = pgTable('calls', {
  id: uuid().primaryKey().defaultRandom(),
  conversationId: uuid().notNull().references(()=>conversations.id,{onDelete:'cascade'}),
  initiatorId: uuid().notNull().references(()=>users.id),   // RESTRICT
  calleeId:    uuid().notNull().references(()=>users.id),
  media: callMediaEnum().notNull(),
  status: callStatusEnum().notNull().default('ringing'),
  endReason: text(),
  createdAt: timestamp({withTimezone:true}).notNull().defaultNow(),
  answeredAt: timestamp({withTimezone:true}),
  endedAt: timestamp({withTimezone:true}),
}, t => ({
  byConv: index('calls_conv_idx').on(t.conversationId, t.createdAt),
  activeUq: uniqueIndex('calls_active_uq').on(t.conversationId).where(sql`status in ('ringing','connecting','active')`),
}));
// messages gains: kind msgKindEnum default 'text', callId uuid references calls (nullable, indexed)
```

**Unread via the existing `last_read_seq`/`GREATEST` cursor:**
- **Completed** call → insert summary, auto-advance *both* participants' cursors (they were present) → recency bump, **no** unread/gold-thread.
- **Missed/rejected/unanswered** → advance the caller's cursor only; the callee's stays behind → the conversation shows **unread with the gold thread**, exactly the desired "📞 Missed call" behavior — zero new unread logic.

**Render:** `MessageRow` switches on `kind`; `'call'` → a compact call-log card ("📞 Audio call · 4:12" / "Missed call" in terracotta / "Declined") with a gold call-back affordance; participates in virtualization like any row. (The existing "empty message → 400" refine guards the user route, not internal call-row inserts — add a call-insert unit test.)

## B.7 Client `RTCPeerConnection` lifecycle + the two gotchas
Caller drives offer/answer post-accept; trickle ICE both ways (**queue remote candidates that arrive before `setRemoteDescription`**, flush after). **Perfect negotiation** for renegotiation glare: caller = impolite, callee = polite; mute = `replaceTrack(null)` (no renegotiation), adding video = `addTrack` → `onnegotiationneeded`. Two omitted-in-v1 gotchas made explicit:
- **Autoplay:** bind the remote `<audio>/<video>` `srcObject` **inside the accept/answer user gesture** — programmatic audio autoplay is blocked and is a silent one-way-audio cause.
- **Track cleanup:** `track.stop()` all local tracks on every exit path (releases the mic/camera LED), `pc.close()`, revoke preview `srcObject`, stop ringtone — in a `finally`.

## B.8 Failure modes (all handled)
Callee offline → immediate missed (no web-push in pilot). No answer → client 35s / server 40s. Busy → `409 CALLEE_BUSY`. Glare → `calls_active_uq` → loser shows incoming. WS drop mid-call → peer gets `call:ended{peer-disconnected}`, both tear down (**no call-resume in pilot** — re-dial). TURN unreachable / ICE failed → 15s → "Couldn't connect" + retry; log candidate types; `iceTransportPolicy:'relay'` test mode proves TURN health. One-way media → `getStats()` inbound=0 → ICE restart + the autoplay fix. Creds expire on long call → ICE restart refetches. Hostile frame → size+parse+allowlist+authz+rate-bucket, `4429` on abuse.

## B.9 Pilot scope
**Cut:** call-resume across reconnect, web-push to offline callees, group/mesh, simulcast/bandwidth control, screen-share, DTMF, recording. **Add (cheap, high value):** bundled mutable ringtone/ringback, local self-preview during ringing, the mandatory `kind='call'` timeline row, `409 CALLEE_BUSY` fast path, an optional `getStats()` connection-quality dot. **New modules:** backend `features/calls/{routes,service,schemas}`, `features/rtc/{routes,service}`, `realtime/callRouter.ts`; frontend `features/calls/` (`useCall` state machine + `RTCPeerConnection`, `CallOverlay`, incoming-ring modal) with a `call:*` router beside `new-message`.

## B.10 Acceptance criteria
A calls B (shared DM) → ring modal → two-way media within a few seconds on-LAN; decline/cancel/busy/no-answer/hang-up all resolve cleanly both sides; cross-network call connects with coturn configured (**verified via relay-only mode**); mid-call WS drop ends gracefully; the call appears as a timeline record and drives missed-unread correctly.

---

# M6c — Group Calls (flagged, not recommended yet)
Mesh dies past ~3–4 people (O(n²) uplink); real group calls need an **SFU** media server to run and scale — a stateful, bandwidth-heavy service. **Effort 3–6 weeks, dominated by operating the SFU.** Do not start until 1:1 is proven; if required, adopt **LiveKit** (open-source, self-hostable, good SDKs) rather than building signaling+SFU from scratch — a decision that would reshape M6b, so settle it *before* investing heavily there.

---

# Cross-cutting

## Brand & UX (from the dossier) — "calm, not loud"
Every reference app is loud; Grove's edge is restraint. Anchors: **Slack Huddles** (audio-first, low-ceremony, ambient) philosophically; **FaceTime** (auto-hiding minimal controls, restraint) visually. Concrete, buildable moves:
- **Voice:** olive "listening" waveform + gold playhead (cheap); **review-before-send as default** (Slack's no-regret model fits premium tone; WhatsApp gestures optional); scrubbable waveform + speed + resume; **never auto-play**.
- **Calls:** a **calm incoming-call surface** — centered cream card on a slow-breathing olive gradient, caller name in Fraunces, one gentle **gold "Answer"** (the dazzle button) + muted-terracotta "Decline"; **no pulsing/flashing** (medium). A **warm, soft ringtone** (felt-piano/marimba, ~2s, respects OS DND) instead of a jarring default (medium). **Auto-hiding minimal in-call controls** (mute · camera · end), end-call always discoverable and terracotta; audio-only collapses to a slim cream bar with a live gold amplitude line — Huddle-like ambient presence. Warm human copy + **quick-decline-with-a-note** ("In focus time — I'll call back").
- **Must-not-break muscle memory:** slide-to-cancel (if press-hold added), tap/swipe-to-answer + red-to-decline, mute = primary one-tap control, minimize-to-PiP, a ring is expected for a 1:1 call (interruptible, DND-aware), speed/scrub/resume on voice, never auto-play.

**Positioning:** calls are the *voice of the calm company channel* — when a written thread wants a two-minute conversation you step into a warm, unhurried call and step back out, without the app ever shouting. A considerate knock on the door, not an alarm.

## Security & privacy (all phases)
Reuse the membership check — you can only voice-message/call people you share a conversation with; calls are offered in **direct** conversations only (not group/broadcast). WebRTC media is SRTP/DTLS-encrypted; even TURN-relayed, coturn forwards **opaque encrypted packets** and cannot read call content (state this in the sign-off). TURN creds are 300s HMAC tokens; rotating `TURN_AUTH_SECRET` is an instant kill switch. Grove does **not** record calls in this plan. No call media is ever stored.

## Requirements-doc boundary (needs explicit sign-off)
The original spec required "no dependency on any other system." **Voice messages stay inside that line.** **Calls do not, in spirit:** even self-hosted coturn means "self-contained" now includes "you run a TURN server," and internet-reaching calls need a public host. This is a conscious, in-house expansion of the boundary (no third party in the media path) — record the sign-off before M6b.

## Testing note
M6a tests like any attachment (§B.8 patterns). Call **signaling logic** (state machine, membership gate, glare unique-index, multi-device race, inbound-frame authz) is unit/integration-testable with mock sockets + a real test DB; actual **media connection** is validated manually and with a headless-WebRTC / `iceTransportPolicy:'relay'` harness (not fully automatable).

---

# Recommended decision path
1. **Build M6a (voice messages) now** — high value, low risk, self-contained, reuses M5. (~3 days.)
2. **Sign off the boundary + choose TURN** (self-hosted coturn for the LAN pilot; cloud coturn or managed for internet).
3. **Build M6b (1:1 calls)** as its own milestone with coturn in Compose — control-plane REST + two WS negotiation frames + the `calls`/`kind='call'` model.
4. **Revisit M6c (group)** only if needed, via LiveKit.
