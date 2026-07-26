# BUILD PLAN — Grove Messaging Portal (M1–M5 Runbook)

Companion to [LOCKED_PLAN.md](LOCKED_PLAN.md) v1.2. This is the *how-to-build*: exact order, commands, files, and the gate that closes each milestone. The LOCKED_PLAN is the authority on design decisions — this runbook never re-decides, it sequences.

**How to use:** work top to bottom. Do not start a step until the previous checkpoint is green. Each milestone ends with a **DoD gate** — if any box is unchecked, the milestone is not done. Every code change lands with its test in the same commit (test-first where the LOCKED_PLAN mandates it).

---

## Phase 0 — Prerequisites & one-time setup

**Verify the toolchain (run these; all must succeed):**
```bash
node -v      # must be v20.x
npm -v       # 10.x ok
docker -v && docker compose version   # Docker Desktop running
git --version
```
If Node isn't 20, install via nvm-windows / volta and pin it. If Docker isn't present, M1 can run Postgres via a local install instead, but Docker is the locked path (requirements §2).

**Decisions to confirm before M1 (from LOCKED_PLAN):**
- [ ] Attachment MIME allowlist = images + PDF + docx/xlsx/pptx only (text/csv/legacy-doc excluded). Sign off or amend.
- [ ] Product name (default codename "Grove").
- [ ] JWT/refresh secrets: you'll generate real ones with `openssl rand -hex 32` into `.env` (never commit).

**Repo init (once):**
```bash
cd /d/Applications/Messages_chat
git init
# root package.json with workspaces, .gitignore, .env.example — created in M1 step 1
```

---

## M1 — Foundation

**Goal:** one command (`docker compose up`) brings up Postgres + backend + frontend; you can register, log in, refresh, and log out in the browser; the full schema is migrated; a seeded admin exists.

### M1.1 Monorepo skeleton
1. Root `package.json` — private, `workspaces: ["backend","frontend"]`, scripts that fan out (`dev`, `build`, `check`, `test`, `lint` via `npm -w backend run …` + concurrently).
2. Root `.gitignore` — `node_modules`, `dist`, `.env`, `backend/uploads/`, `playwright-report/`, coverage.
3. Root `.env.example` + `backend/.env.example` + `frontend/.env.example` — every key from LOCKED_PLAN §B.1 documented; copy to `.env` and fill secrets.
4. `docs/` already exists — leave it.

**Checkpoint:** `npm install` at root resolves both workspaces with no errors.

### M1.2 Backend scaffold
```bash
cd backend
npm init -y
# set "type":"module" in package.json
npm i express@4 drizzle-orm pg zod jsonwebtoken bcrypt cookie-parser cors helmet ws pino pino-http express-rate-limit dotenv
npm i -D typescript tsx vitest supertest @types/express @types/node @types/pg @types/jsonwebtoken @types/bcrypt @types/cookie-parser @types/cors @types/ws @types/supertest drizzle-kit eslint
npx tsc --init   # then set: strict true, module NodeNext, moduleResolution NodeNext, target ES2022, outDir dist
```
Create the directory tree from LOCKED_PLAN §B.1 (`src/config`, `db`, `middleware`, `lib`, `storage`, `realtime`, `features/{auth,users,conversations,messages,attachments}`, `scripts`, `tests`).

Files, in this order:
1. `src/config/env.ts` — Zod-parse `process.env` → typed `Config`; **crash at boot** on any missing/invalid var.
2. `src/db/schema.ts` — **all 6 tables** exactly per LOCKED_PLAN §B.3 (users w/ `lower(email)` unique, conversations w/ `direct_key` partial unique index, members composite PK + `cm_user_idx`, messages w/ `msg_conv_seq_idx` only, refresh_tokens, attachments). Schema lands complete in M1 even though features come later.
3. `src/db/client.ts` — `pg.Pool` (max 10, `statement_timeout`) → `drizzle(pool)`.
4. `src/db/migrate.ts` — programmatic migrator (used by container entry + tests).
5. `drizzle.config.ts` → `npx drizzle-kit generate` → commit `drizzle/0000_init.sql`.
6. `src/lib/` — `errors.ts` (AppError hierarchy), `jwt.ts`, `password.ts` (bcrypt cost 12), `crypto.ts` (randomToken, sha256hex), `cookies.ts`.
7. `src/middleware/` — `request-context.ts` (pino, redacts authorization/cookie/password), `error.ts` (Zod/AppError → envelope), `validate.ts`, `require-auth.ts`, `require-admin.ts`, `rate-limit.ts`.
8. `src/app.ts` — `createApp(deps)` assembles middleware + routers; `/health` + `/ready`.
9. `src/server.ts` / `src/index.ts` — compose root: env → db → migrate → storage → hub → app → listen.

**Checkpoint:** `npm -w backend run check` (tsc) clean; `GET /health` returns 200 locally.

### M1.3 Auth feature (test-first)
1. Write failing tests first: `tests/integration/auth.api.test.ts` (register→login→refresh→logout lifecycle) + `tests/unit/auth.service.test.ts`.
2. Implement `features/auth/` — `schemas.ts` (Zod), `auth.repo.ts`, `auth.service.ts` (hash, issue access JWT, rotating refresh w/ sha-256 hash, **all-active-family revoke on reuse**, email normalization), `auth.routes.ts` (register/login/refresh/logout/me).
3. `features/users/` minimal + `POST /admin/invites` + `POST /admin/invites/redeem` (create admin row + one-time hashed set-password token).
4. `scripts/seed-admin.ts` — idempotent first-admin upsert from `SEED_ADMIN_*`.

**Mandated error-path tests (must exist and pass):** duplicate email 409; wrong password/unknown email 401 (identical body); revoked-refresh reuse → 401 + family revoked; auth rate-limit 429; protected route no/expired token → 401 empty body.

### M1.4 Frontend scaffold
```bash
cd ../frontend
npm create vite@latest . -- --template react-ts
npm i @tanstack/react-query wouter react-hook-form zod @hookform/resolvers
npm i -D tailwindcss@3 postcss autoprefixer @playwright/test
npx tailwindcss init -p
# shadcn/ui: init and add ONLY the primitives you use (button, input, dialog, avatar, badge, toast)
```
1. `tailwind.config.ts` — paste the theme.extend + the `:root`/`.dark` CSS-var block from LOCKED_PLAN §A.6 (this is the whole design system wired in on day one).
2. `src/index.css` — Tailwind layers + the semantic CSS vars + self-hosted `@font-face` (Inter preload, Fraunces `font-display:optional`).
3. `src/lib/` — `api-client.ts` (attaches access token, single-flight refresh-on-401), `query-client.ts`, `queryKeys.ts`.
4. `src/features/auth/` — `auth-store.ts` (access token **in memory only**), `api.ts`, `hooks.ts`, Login/Register pages (react-hook-form + zodResolver), `AuthGuard`.
5. `App.tsx` + wouter routes.

### M1.5 Docker Compose
- `backend/Dockerfile` (node:20-alpine, `npm ci`, build; CMD = migrate-then-start), `frontend/Dockerfile` (multi-stage: vite build → nginx serving `dist`, nginx proxies `/api` + `/ws` → backend).
- `docker-compose.yml` — postgres:16 (healthcheck `pg_isready`, `pgdata` volume), backend (depends_on db healthy, `uploads` volume, `/ready` healthcheck), frontend (depends_on backend healthy).

### ✅ M1 DoD gate
- [ ] `docker compose up --build` starts all three; migration applies on cold start.
- [ ] Register → login → refresh → logout works in the browser.
- [ ] Seeded admin can call `POST /admin/invites`.
- [ ] `npm run check` + `npm run lint` clean in **both** packages.
- [ ] All M1 tests green (happy + the 5 error paths).
- [ ] Short demo recorded.

---

## M2 — Direct messaging

**Goal:** two users hold a 1:1 conversation over REST with paginated, seq-ordered history and optimistic sends. (No live push yet — a short polling fallback until M3.)

### Steps
1. **Users search** — `GET /users?q=&limit=` + `UserPicker`.
2. **Conversations (test-first)** — `POST /conversations/direct` create-or-reuse via `direct_key` (test the concurrent-create race → one row); `GET /conversations` with the **single lateral-join query** (preview + recency + unread, LOCKED_PLAN §C.2); `GET /conversations/:id`.
3. **Messages** — `POST /conversations/:id/messages` **as multipart from the start** (text-only, files-optional now); body-or-attachment Zod refine; the **per-conversation advisory lock** around insert (LOCKED_PLAN §B.3); `GET …/messages?before_seq=&limit=` (cap 50, default 30); `GET …/backfill?after_seq=` (built now, consumed M3).
4. **Frontend** — `ConversationList` + `ConversationListItem` (gold unread thread), `ChatLayout`, `MessageList` (infinite query, page 0 = newest, `getPreviousPageParam` = oldest seq), `MessageComposer` (Enter-to-send, optimistic insert with `clientMsgId`), DM bubble components with borders per §A.5. Temporary `refetchInterval` fallback until M3.

**Mandated error-path tests:** non-member history/post → 404; empty message → 400; attachment-only (null body) accepted; no duplicate direct thread under concurrency.

### ✅ M2 DoD gate
- [ ] Two users converse end-to-end via compose.
- [ ] Concurrent direct-create test proves single thread.
- [ ] History proven ordered by seq and capped (no full dump).
- [ ] Optimistic send renders instantly; reconciles by `clientMsgId`.
- [ ] check/lint/tests green; demo recorded.

---

## M3 — Real-time

**Goal:** live delivery under ~1s; reconnect backfills by seq with no double-render.

### Steps
1. **WS server** — `realtime/ws-server.ts` upgrade auth via `Sec-WebSocket-Protocol` header (verify JWT on upgrade, `4401` reject); `realtime/hub.ts` (`Map<userId, Set<socket>>`); `realtime/events.ts` (Zod event shapes incl. `clientMsgId` in `new-message`).
2. **Fan-out** — after the message-insert commit, look up members (indexed), serialize the frame once, send `new-message` to connected members + `unread-update` to non-senders. Heartbeat = protocol ping/pong + `isAlive` sweep (30s). Backpressure: terminate on `bufferedAmount > 1MB` across two consecutive ticks.
3. **Frontend realtime** — `realtime/ws-client.ts` (jittered backoff reconnect, refresh-then-reconnect on 4401), `use-realtime.ts` (patch cache via `setQueryData` — history *and* the conversation-list; never `invalidateQueries` on live events), `dedupe.ts` (by message `id`; `clientMsgId` reconciliation replaces optimistic rows in place).
4. **Reconnect flow** — on open, per-conversation `after_seq` backfill → dedupe merge; `invalidateQueries(['conversations'])` once to resync never-opened conversations. Remove the M2 polling fallback.
5. **Virtualization** — `@tanstack/react-virtual` with the three locked behaviors (prepend anchoring, auto-follow-when-pinned + "N new ↓" gold pill, initial scroll-to-bottom).

**Mandated tests:** unauthorized upgrade rejected; two-browser delivery <1s; kill-socket → backfill → **no duplicate render** (incl. own-message echo/ack race); 4401 → refresh-then-reconnect; backpressure terminate → reconnect → consistent.

### ✅ M3 DoD gate
- [ ] Live delivery <1s across two browser contexts.
- [ ] Reconnect/backfill/dedupe Playwright test green.
- [ ] Timing instrumentation (server 3-mark log + client e2e batch) in place; budgets met.
- [ ] check/lint/tests green; demo recorded.

---

## M4 — Groups & broadcast

**Goal:** group creation/membership/permissions; admin broadcasts that render as letterhead and are read-only for non-admins.

### Steps
1. **Permissions (test-first)** — `conversations/permissions.ts`; unit-test **every matrix cell** (LOCKED_PLAN §B.6) table-driven, including broadcast-post = role `admin` (owner or global admin) and owner-leave rule.
2. **Group CRUD** — create with members (creator = owner); `PATCH` rename; `DELETE` = **service op** that deletes descendant blobs via `storage.delete` then cascades rows; add/remove members; leave (with ownership-transfer rule).
3. **Broadcast** — admin-only create with explicit member set; read-only posting guard for non-admins; owner membership edits post-creation.
4. **Membership-changed WS events** — removed user loses REST (404) + WS immediately; client drops the conversation.
5. **Frontend** — NewGroup/NewBroadcast dialogs, MembersPanel, read-only composer strip ("Only admins can post here"), flat-row channel layout, and the **letterhead broadcast card** (olive rule, gold wax-seal, Fraunces heading, ceremonial entrance) per §A.5.

**Mandated tests:** non-owner rename/delete 403; member removing another 403; non-admin broadcast post 403; removed member cut off (404 + no WS); broadcast membership change immediate; late-joiner reads full pre-join history; delete cascades rows **and** removes blobs.

### ✅ M4 DoD gate
- [ ] Every permission-matrix cell has a passing test.
- [ ] Removed member proven cut off immediately.
- [ ] Broadcast read-only + letterhead rendering demoed.
- [ ] check/lint/tests green; demo recorded.

---

## M5 — Attachments, unread state & polish

**Goal:** secure file/image sharing behind the storage interface; accurate unread counts; final design polish, accessibility, performance gates, and docs.

### Steps
1. **Storage** — `storage/StorageProvider.ts` (stream-shaped `put(key,Readable)`/`get(key):Readable`/`delete`) + `local-disk-storage.ts`; a contract test suite runnable against any future impl.
2. **Upload path** — the multipart message-send now does: multer disk-stream → magic-byte verify (`file-type`, allowlist) → `storage.put` under opaque `yyyy/mm/<uuid>` key → insert message + attachment rows in one tx → compensate (`storage.delete`) on tx failure.
3. **Download** — `GET /attachments/:id` membership JOIN → stream with `nosniff` + `Content-Disposition`; non-member 404.
4. **Thumbnails** — `sharp` at upload (≤320px, WebP q≈70) + stored `width`/`height`; list renders thumbnail + `aspect-ratio` box; full image in a lightbox; blob-URL LRU on the client.
5. **Unread** — `POST /conversations/:id/read` (`GREATEST` non-regression) + `unread-update` fan-out; frontend badges + mark-read-on-view (debounced); own-sent messages advance own cursor.
6. **Polish** — full a11y pass (focus rings, reduced-motion, color-blind cues per §A.7), skeletons, empty states, toasts; **Lighthouse CI** (LCP/CLS/INP) + **`size-limit`** budget gates wired into CI; README + `.env.example` audit; ADRs finalized (global-seq lock, UUID keys, single-process WS).

**Mandated tests:** oversize 413; spoofed-MIME 415 + **nothing persisted**; non-member download 404; identical bytes round-trip; conversation-delete removes rows **and** blobs; mark-read non-regression; unread-count exact at the boundary.

### ✅ M5 DoD gate (= release gate)
- [ ] All §4.4 rejection paths tested.
- [ ] Unread math exact; blob cleanup verified.
- [ ] Full Playwright smoke green from `docker compose up`.
- [ ] Lighthouse + bundle budgets pass in CI; coverage ≥80% on features/lib.
- [ ] README lets a cold-start newcomer run it; demo recorded.

---

## Cross-cutting conventions (apply in every milestone)
- **Test-first** for anything the LOCKED_PLAN marks mandated; ship each story with happy + ≥1 error test in the same commit.
- **Files stay small** — split by feature, never grow one giant router/service (§5 NFR).
- **No hardcoded secrets/ports/hosts** — everything via env; `.env.example` stays current.
- **Strict TS, no unjustified `any`.**
- **Commit at each green checkpoint**, not just at milestone end; branch per milestone (`m1-foundation`, …).
- **Definition of Done is the requirements §8 checklist**, repeated at every milestone gate above.

## Suggested order of my involvement
1. You confirm the Phase 0 decisions.
2. I scaffold M1.1–M1.5, we get `docker compose up` green, you log in.
3. We proceed one milestone at a time — each ends with a running, tested, demoable slice before the next begins.
