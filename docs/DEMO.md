# Grove — Demo & Handoff Walkthrough

A guided tour for showing Grove off and for a teammate picking it up. Everything here has been verified against a real Postgres. Companion docs: [LOCKED_PLAN.md](LOCKED_PLAN.md) (design + architecture), [BUILD_PLAN.md](BUILD_PLAN.md) (how it was built), [README.md](../README.md) (setup reference).

---

## 1. Run it in 3 minutes

**Prerequisites:** Node 20, and a PostgreSQL 16+ (this machine already has Postgres 18 on port 5433).

```bash
# from the repo root
npm install

# one-time: create the database + role (psql prompts for your postgres password)
& "D:\Program Files (x86)\18\bin\psql.exe" -U postgres -h localhost -p 5433 \
  -c "CREATE ROLE grove LOGIN PASSWORD 'grove_local_only';" \
  -c "CREATE DATABASE grove OWNER grove;"

# one-time: apply schema + seed the first admin
npm -w backend run db:migrate
npm -w backend run db:seed:admin

# run both servers (backend :3000, frontend :5173)
npm run dev
```

Open **http://localhost:5173**.

**Accounts for the demo:**
- **Admin:** the email and password you set as `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` in your (gitignored) `backend/.env` — needed to show broadcasts. Never commit these values.
- **Regular users:** register any from the signup screen (e.g. `maya@grove.test` / `grovetest123`). Use an **incognito window** for a second simultaneous user so you can show real-time delivery.

> Tip: keep two browser windows side by side — one signed in as the admin, one incognito as a regular user — so every real-time moment is visible live.

---

## 2. The 6-scene demo script

Each scene shows one capability and the design detail that makes it feel premium.

### Scene 1 — Sign in (the brand)
Land on the login screen. Point out the **olive-and-cream palette** and the **Fraunces** serif wordmark — deliberately unlike any chat app. Sign in as admin; the header shows the **"· admin"** badge.

### Scene 2 — Start a direct message
Tap **＋ → New direct message**, search a user, click them. Send a message. In the second window (that user), it appears **within a second, no refresh** — that's the WebSocket layer, not polling. Note the **soft cream bubbles** for DMs and the message reconciling from "sending" to sent instantly (optimistic send).

### Scene 3 — The gold unread thread
From window A, send a message to user B while B is looking at a *different* conversation. In B's sidebar, watch the **gold left-edge bar + count pill** appear and the name go bold — the unified "gold thread" unread system. Open the conversation and the badge **clears on view** (mark-read).

### Scene 4 — A group channel
**＋ → New group**, name it, pick 2+ people, create. Any member can post; everyone sees it live. Try renaming as a non-owner (via a second account) — it's blocked. Groups use flat, scannable rows with sender names.

### Scene 5 — An admin broadcast (the signature)
As **admin**: **＋ → New broadcast** (this option only appears for admins), pick members, create. Post an announcement — it renders as a **letterhead card**: olive top rule, gold wax-seal, Fraunces heading, "Delivered quietly" footer. Switch to a member's window: they **see it but have no composer** — just "Only admins can post in this broadcast channel."

### Scene 6 — Secure attachments
In any conversation, click **＋** by the composer, attach an image, send. It renders **inline**. Attach a PDF — it shows as a download card. Then the security beat: rename a `.txt` file to `.png` and try to attach it — the server **rejects it** because it verifies the actual file bytes, not the extension. Downloads are membership-checked: a non-member can never fetch the file even with its ID.

---

## 3. What makes it "outstanding" (talking points)

- **Unoccupied brand territory.** Olive/cream/gold with an editorial serif — every rival is loud purple, dark blurple, or utility green/blue. Gold appears *only* on actions and unread, so it reads premium by scarcity.
- **Broadcasts made visible.** The one feature competitors bury in settings is Grove's showpiece — announcements that arrive "like a letter, not a ping."
- **It feels alive.** Sub-second delivery, optimistic sends, instant conversation switching from warm cache — the antidote to "calm tools feel dead."
- **Genuinely secure.** Rotating refresh tokens with reuse-detection, magic-byte file verification, opaque storage keys, membership-checked everything, uniform 404s so membership can't be probed.

---

## 4. Architecture at a glance (for the next developer)

```
grove/
├─ backend/   Node 20 · Express · Drizzle · Postgres · ws
│  └─ src/features/{auth, users, conversations, messages, attachments}
│     each: routes → service (rules + permissions) → repo (Drizzle)
│  realtime/  ws hub + upgrade auth        storage/  put/get/delete (local disk; S3-swappable)
└─ frontend/  React 18 · Vite · Tailwind · TanStack Query · wouter
   └─ src/features/{auth, conversations, messages, users, realtime}
```

**Load-bearing decisions** (all in LOCKED_PLAN, all implemented):
- Global `bigserial` message `seq` under a **per-conversation advisory lock** → strict order, race-free reconnect backfill.
- WebSocket events **patch the TanStack cache** (never refetch); reconnect backfills by `seq`; dedupe by `id` + `clientMsgId` so a message never double-renders.
- Refresh tokens are httpOnly/Secure/SameSite cookies stored as SHA-256 hashes; reuse revokes the whole family.
- Storage is a stream-shaped interface — swapping local disk for S3 touches one file.

**Test suite:** `TEST_DATABASE_URL=postgres://grove:grove_local_only@localhost:5433/grove npm -w backend run test` → 37 tests (unit + integration + WebSocket) covering every acceptance criterion and its mandated error path.

**Daily commands:** `npm run dev` · `npm run check` · `npm run lint` · `npm run test` · `npm run build`.

---

## 5. Known deferred items (honest list)

Functional pilot is complete. Deferred, none blocking a demo:
- **Image thumbnails** (`sharp`) — full images load lazily for now.
- **Message-list virtualization** — only matters with very long histories.
- **Docker one-command run** — compose files are written but unverified (Docker not installed on the dev machine); `npm run dev` against local Postgres is the proven path.
- **Lighthouse / bundle-size CI gates** — no CI system wired in the local setup.
