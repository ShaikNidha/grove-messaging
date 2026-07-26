# Grove — Messaging Web Portal

A standalone, internal-pilot messaging portal: 1:1 DMs, group channels, admin broadcasts, secure attachments, and real-time delivery. Its own database, its own auth, its own deployable service.

- **Plan:** [docs/LOCKED_PLAN.md](docs/LOCKED_PLAN.md) — architecture, design system, optimization, differentiation (v1.2).
- **Build runbook:** [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) — the M1–M5 sequence.
- **Requirements:** [docs/messaging-app-requirements.md](docs/messaging-app-requirements.md).

## Status

**Milestone 1 (Foundation) — done.** Monorepo, full schema + migration, JWT auth (register / login / rotating refresh / logout / reuse-detection), admin invite + redeem, seeded first admin, themed login. Verified running against local Postgres.

**Milestone 2 (Direct messaging) — done.** User search, direct conversations (create-or-reuse, no duplicates), the conversation sidebar with the gold unread thread + last-message preview + unread counts (single-query), message send (multipart, per-conversation seq lock) with optimistic UI, and seq-paginated history.

**Milestone 3 (Real-time) — done.** WebSocket layer (`ws`) with upgrade-time JWT auth (token via `Sec-WebSocket-Protocol`, `4401` on failure), an in-memory fan-out hub with heartbeat + backpressure, post-commit message fan-out, and a client that reconnects with jittered backoff, refreshes on `4401`, backfills by `seq` on reconnect, and dedupes/reconciles by `id`+`clientMsgId`. Live delivery measured at ~13ms locally.

**Milestone 4 (Groups & broadcast) — done.** Group channels (creator = owner) and admin-only broadcast channels with an explicit member set. Full permission matrix (owner/member/global-admin), broadcast read-only for non-admins, owner-leave ownership transfer, `membership-changed` WebSocket events, and full-history-for-current-members (no partial/late-join). UI: create-group/broadcast from the sidebar, type glyphs + megaphone, read-only composer strip, and broadcasts rendered as **letterhead announcement cards**.

**Milestone 5 (Attachments & unread state) — done.** File/image attachments behind a stream-shaped storage interface (local disk; S3-swappable), magic-byte MIME verification against an allowlist, opaque storage keys, membership-checked streaming downloads (non-member → 404), verify-before-store with compensation on failure, and cascade blob cleanup on conversation delete. Mark-read endpoint (`GREATEST`, never regresses) with live `unread-update` events; the composer attaches files, images render inline via auth-gated blob URLs (LRU-cached), and unread badges clear on view. 37 backend tests green.

**Milestone 7 (Scheduled Send + Quiet Hours) — done.** Grove's signature "arrives like a letter, not a ping" feature, fully self-contained. Schedule a message for later (day-aware presets or a custom time); an in-process delivery ticker fires it through the normal send path (advisory lock → seq → fan-out → unread), exactly-once via a partial-unique idempotency guard, with delivery-time membership/permission re-checks, catch-up after downtime, and crash recovery. Quiet hours (a per-user recurring window + IANA timezone, DST-correct via dependency-free `Intl` helpers) honestly govern only in-app surfacing, and power a non-blocking DM "in focus until 9:00 — schedule for then?" nudge. Text-only v1. 57 backend tests green (incl. 6 DST/time cases); the live ticker verified delivering end-to-end.

**Milestone 8 (First Light — morning digest) — done.** The payoff of quiet hours, frontend-only and self-contained. Return after a night away and instead of a badge avalanche you get one composed "letter": *"Good morning — 7 messages waited quietly while you rested,"* with broadcasts elevated as letterhead mini-cards ("From the grove"), recency-sorted conversation rows, mark-all-read, and a signature gold "first-light horizon" that draws like dawn. A localStorage epoch gate shows it at most once per morning (never on reload); a "☀ Catch up" header button opens it on demand any time. Computed entirely from the existing conversations cache — zero backend, 57 tests still green.

**Typography** — self-hosted variable fonts (Fraunces for display, Inter for body, JetBrains Mono for data) via `@fontsource`, bundled by Vite (no external CDN, CSP-safe).

**Milestone 6a (Voice messages) — done.** Record a voice clip in the composer (tap-to-toggle, live waveform, 5-min cap), sent through the existing attachment pipeline (zero new endpoints) with magic-byte-verified audio MIME types, `duration_ms` + `waveform_peaks` metadata, and a custom olive/gold player (waveform scrubber, speed control, keyboard seek). Conversation list shows "🎤 Voice message · 0:12" without downloading the clip. 43 backend tests green. Audio/video **calls (M6b/M6c)** are designed in [docs/M6_VOICE_AND_CALLS_PLAN.md](docs/M6_VOICE_AND_CALLS_PLAN.md) but not built — M6b needs a TURN-server sign-off first.

**Deferred polish** (not functional gaps; tracked for a follow-up): server-side image thumbnails (`sharp`), message-list virtualization, and Lighthouse/bundle CI gates.

All five core milestones plus voice messages are functionally complete.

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

They need a throwaway Postgres. Point `TEST_DATABASE_URL` at one and run:
```bash
TEST_DATABASE_URL=postgres://grove:grove@localhost:5432/grove_test npm -w backend run test
```
Without `TEST_DATABASE_URL` the integration suite self-skips so the unit run stays green.

## Security notes

- Secrets live only in `.env` files, which are gitignored — never commit them.
- Refresh tokens are httpOnly + Secure + SameSite=Strict cookies, stored server-side as SHA-256 hashes; reuse of a rotated token revokes the whole family.
- Public registration can only create `user` accounts; admins come from the CLI seed or an authenticated invite.
