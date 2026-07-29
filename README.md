# Grove — Messaging Web Portal

A standalone internal messaging portal: 1:1 DMs, group channels, admin broadcasts, secure attachments, voice messages, and real-time delivery. Its own database, its own auth, its own deployable service — **no external dependencies at all.**

## What makes it different

Most chat tools treat a message as an interruption to deliver *now*, then bolt on "do not disturb" to apologise for the noise they created. Grove inverts that. The thesis is one line — **official word arrives like a letter, not a ping** — and it's a mechanism, not a tagline:

- **Scheduled send + quiet hours.** Write when you have something to say; it reaches the other person when they're ready. Quiet hours are *honest* about what they control — Grove silences Grove (badges, tab title, in-app surfacing), never pretending to have silenced your OS or held a message back. Composing to someone in focus offers, without blocking you, to deliver at 9:00 instead.
- **First Light, a composed morning arrival.** Come back after a night away and instead of a badge avalanche you get one dated letter: *"Good morning — 7 messages waited quietly while you rested."* It's finite: you read it, you're caught up. An epoch gate means it appears once per morning and never on a reload.
- **Broadcasts that look like announcements.** Admin posts render as letterhead cards — olive rule, gold seal, serif heading — and acknowledgments gather **in the footer rule**, the way a document gathers signatures.
- **Restraint as the design system.** Olive green and creamy white with a *scarce* gold accent: gold appears only on the primary action and on unread. Reactions are a curated six (👍 ✅ 👀 🙏 🎉 ❓ — six speech acts, not six approvals), one per person, rendered in olive with no bouncing. Every contrast pairing is WCAG-verified.
- **Correctness where it's invisible.** A global message `seq` under a per-conversation advisory lock so reconnect-backfill can never skip a message; exactly-once scheduled delivery via a partial-unique idempotency guard; DST-correct quiet hours in ~60 lines of dependency-free `Intl`; WebSocket reaction frames carrying absolute counts because the socket is deliberately lossy and reactions have no backfill to reconcile with.

Design and architecture were locked before implementation, then reviewed by specialist passes that overturned several of the original decisions — the reasoning, including what was rejected and why, is in `docs/`.

- **Plan:** [docs/LOCKED_PLAN.md](docs/LOCKED_PLAN.md) — architecture, design system, optimization, differentiation (v1.2).
- **Build runbook:** [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) — the M1–M5 sequence.
- **Demo walkthrough:** [docs/DEMO.md](docs/DEMO.md) — run it and show it in six scenes.

## Status

Nine milestones shipped. **103 backend tests + 25 frontend tests green** (unit + integration + WebSocket) at **90.6% backend statement coverage**, strict `tsc` and lint clean in both packages. Every push and pull request runs the full suite against a real PostgreSQL in CI, builds both container images, and enforces the coverage floor — so those numbers are checked, not claimed.

**M1 — Foundation.** Monorepo, full schema + migrations, JWT auth (register / login / rotating refresh with reuse-detection / logout), admin invite + redeem, seeded first admin, themed login.

**M2 — Direct messaging.** User search, direct conversations (create-or-reuse via a canonical `direct_key`, race-proof), the conversation sidebar with the gold unread thread + preview + unread counts in a single lateral-join query, message send under a per-conversation seq lock with optimistic UI, seq-paginated history.

**M3 — Real-time.** A `ws` layer with upgrade-time JWT auth (token via `Sec-WebSocket-Protocol`, `4401` on failure), an in-memory fan-out hub with heartbeat and backpressure, post-commit fan-out, and a client that reconnects with jittered backoff, refreshes on `4401`, backfills by `seq`, and dedupes by `id` + `clientMsgId`. Delivery measured at ~13 ms locally.

**M4 — Groups & broadcast.** Group channels (creator = owner) and admin-only broadcast channels with an explicit member set. Full permission matrix, broadcast read-only for non-admins, owner-leave ownership transfer, `membership-changed` events, and full history for every current member (no partial/late-join). Broadcasts render as **letterhead announcement cards**.

**M5 — Attachments & unread state.** Attachments behind a stream-shaped storage interface (local disk, S3-swappable in one file), magic-byte MIME verification against an allowlist (the client's declared type is ignored), opaque storage keys, membership-checked streaming downloads (non-member → 404), verify-before-store with compensation, and cascade blob cleanup. Mark-read uses `GREATEST` so a stale read can never lower the cursor.

**M6a — Voice messages.** Tap-to-toggle recorder with a live waveform and a 5-minute cap, sent through the existing attachment pipeline (**zero new endpoints**), with `duration_ms` + `waveform_peaks` and a custom olive/gold player (scrubber, speed control, keyboard seek). The conversation list shows "🎤 Voice message · 0:12" without downloading the clip.

**M7 — Scheduled send + quiet hours.** An in-process ticker delivers due messages through the *normal* send path, so they inherit seq, unread and fan-out unchanged; exactly-once via a partial-unique idempotency guard, with delivery-time membership re-checks, downtime catch-up and crash recovery. Quiet hours are a recurring window + IANA timezone, DST-correct via dependency-free `Intl` helpers.

**M8 — First Light.** The morning digest described above — computed entirely from the existing conversations cache, so **zero backend**.

**M9 — Reactions & pinning.** The curated six stored as stable short codes rather than emoji glyphs (`❤` vs `❤️` and skin-tone modifiers are different strings that render identically, and would slip past a unique index). **One reaction per person**, replace-on-new, so a message can never exceed six chips by construction. Aggregates batch-load per page alongside attachments; `reactedByMe` is viewer-scoped. Members may react in read-only broadcasts — acknowledgment is not authorship — while posting stays forbidden. Plus per-user **conversation pinning** to the top of your sidebar, ordered `pinned_at DESC NULLS LAST` with a tie-breaker that fixes a pre-existing ordering jitter.

## Not built (deliberately, and documented)

- **1:1 audio/video calls (M6b).** Fully designed in [docs/M6_VOICE_AND_CALLS_PLAN.md](docs/M6_VOICE_AND_CALLS_PLAN.md) — control-plane REST, two WebSocket negotiation frames, calls-as-timeline-messages. Deferred because reliable cross-network calls need a **TURN server**, and roughly 15–25% of calls fail *silently* without one. That's the only feature that would break the "runs entirely on its own" constraint, so it needs an explicit sign-off rather than a quiet assumption. Group calls would need an SFU and are a separate project.
- **Message-pinning** (pin a message inside a thread). Designed in [docs/M9_REACTIONS_AND_PINNING_PLAN.md](docs/M9_REACTIONS_AND_PINNING_PLAN.md); it carries a permission matrix, a concurrency-safe cap, and two non-trivial front-end refactors — the honest scope seam of M9.
- **Deferred polish:** server-side image thumbnails (`sharp`), message-list virtualization, and Lighthouse/bundle-size CI gates.

**Typography** — self-hosted variable fonts (Fraunces for display, Inter for body, JetBrains Mono for data) via `@fontsource`, bundled by Vite: no external CDN, CSP-safe.

## Stack

TypeScript (ESM) · Node 20 · Express 4 · Drizzle ORM + PostgreSQL · Zod · JWT + bcrypt · `ws` · Vitest/supertest — and React 18 · Vite 6 · Tailwind 3 · TanStack Query · wouter. Monorepo with `backend/` + `frontend/`.

## Prerequisites

- Node 20.x, npm 10.x
- Docker Desktop (for the one-command run) **or** a local/cloud PostgreSQL 16

## First-time setup

```bash
# 1. install all workspaces
npm install

# 2. create your env files from the examples and fill secrets
cp .env.example .env                 # root (docker compose)
cp backend/.env.example backend/.env # backend
cp frontend/.env.example frontend/.env
# generate secrets:  openssl rand -hex 32   (JWT_ACCESS_SECRET and ADMIN_INVITE_SECRET)
```

## Run — with Docker (locked path)

```bash
docker compose up --build
```
Brings up Postgres + backend + frontend. The backend migrates, seeds the first admin (from `SEED_ADMIN_*`), then starts. Open **http://localhost:5173**.

## Run — without Docker (local Postgres)

```bash
# point backend/.env DATABASE_URL at your Postgres, then:
npm -w backend run db:migrate      # apply migrations
npm -w backend run db:seed:admin   # create the first admin (idempotent)
npm run dev                        # backend :3000 + frontend :5173 (Vite proxies /api and /ws)
```

## Everyday scripts (run from repo root)

| Command | What |
|---|---|
| `npm run dev` | backend + frontend in watch mode |
| `npm run check` | strict `tsc` type-check, both packages |
| `npm run lint` | ESLint, both packages |
| `npm run test` | Vitest (backend unit + integration; frontend) |
| `npm run build` | production build, both packages |
| `npm run db:generate` | generate a new Drizzle migration from the schema |
| `npm run db:migrate` | apply migrations |
| `npm run db:seed:admin` | ensure the seeded admin exists |

## Running the integration tests

They need a Postgres to talk to. Point `TEST_DATABASE_URL` at one and run:
```bash
TEST_DATABASE_URL=postgres://grove:<your-password>@localhost:5433/grove npm -w backend run test
```
Without `TEST_DATABASE_URL` the integration suites self-skip so the unit run still passes — useful in CI before a database exists.

## Security notes

- Secrets live only in `.env` files, which are gitignored — never commit them.
- Refresh tokens are httpOnly + Secure + SameSite=Strict cookies, stored server-side as SHA-256 hashes; reuse of a rotated token revokes the whole family.
- Public registration can only create `user` accounts; admins come from the CLI seed or an authenticated invite.
