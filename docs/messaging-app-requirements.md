
# Messaging Web App — Requirements for Intern Team

Version 1.1 · Draft date: 2026-07-22 · Owner: Sahith

**Target maturity: internal pilot.** Not a throwaway demo — auth, permissions, and attachment handling must be genuinely secure. Admin tooling, retention policy, and polish can stay minimal, but nothing in the security/permissions path gets hand-waved.

## 1. Objective

Build a standalone messaging web application: users can send direct 1:1 messages, participate in group/broadcast channels, share file and image attachments, and receive messages in real time. The app should stand entirely on its own — its own database, its own auth, its own deployable service — with no dependency on any other system. Treat it as a product in its own right, not a feature bolted onto something else.

## 2. Tech Stack (required)

Use this stack exactly — it is a hard requirement, not a suggestion, so keep implementation choices within it rather than introducing alternatives.

**Backend**
- TypeScript (ESM), Node 20, Express 4
- Drizzle ORM + PostgreSQL for persistence
- Zod for all input validation (request bodies, query params)
- Auth: JWT (access token) + bcrypt for password hashing
- Real-time transport: `ws` (WebSocket), not a third-party real-time SaaS
- Tests: Vitest for unit tests; Playwright (or supertest) for API/integration tests

**Frontend**
- React 18 + Vite 6 + TypeScript
- Tailwind CSS 3 + Radix UI / shadcn/ui components
- TanStack Query for server state; wouter for routing
- react-hook-form + Zod for form validation
- Feature-based folder structure: `src/features/<feature-name>/`

**Repo/tooling**
- Single monorepo with `backend/` and `frontend/` at the top level
- `npm run dev`, `npm run check` (tsc), `npm run test`, `npm run lint` must all work from each package
- Docker Compose for local Postgres + backend + frontend, so anyone can run the whole stack with one command

## 3. Data Model (minimum)

- **User**: id (uuid), name, email (unique), password_hash, role (`user` | `admin`), created_at
- **Conversation**: id (uuid), type (`direct` | `group` | `broadcast`), name (nullable, for groups/broadcasts), created_by, created_at
- **ConversationMember**: conversation_id, user_id, joined_at, role (`member` | `owner`), last_read_seq (bigint, default 0) — the read cursor; see §4.6
- **Message**: id (uuid), conversation_id, sender_id, body (text, nullable if attachment-only), seq (bigserial, globally monotonic, used for ordering/backfill — see §4.6), created_at
- **RefreshToken**: id (uuid), user_id, token_hash, created_at, expires_at, revoked_at (nullable) — backs logout/rotation; see §4.1
- **Attachment**: id (uuid), message_id, storage_key (opaque, server-generated), original_file_name (display only, sanitized), mime_type (server-verified), size_bytes, created_at

Note vs v1.0: `edited_at`/`deleted_at` on Message are **dropped** — edit/delete is out of scope for this pass (§7). Interns can extend the model (e.g. reactions) but this is the floor — don't ship less than this.

## 4. Functional Requirements

Written as user stories with acceptance criteria (Given/When/Then). Each story must have working code, passing tests, and a manual demo before it's considered done.

### 4.1 Authentication
**As a** user, **I want** to register and log in, **so that** I can access my conversations securely.
- Given a new email, when I register with a valid email + password, then an account is created with role `user` (never `admin` — see below) and I receive an access token.
- Given valid credentials, when I log in, then I receive a short-lived access token (JWT, ~30 min) and a refresh token is set as an httpOnly, Secure, SameSite cookie (never stored in localStorage or app-readable JS state).
- Given a valid refresh cookie, when the access token expires and the client calls the refresh endpoint, then a new access token is issued and the refresh token is rotated (old one revoked, recorded in `RefreshToken.revoked_at`).
- Given a logged-in session, when the user logs out, then the refresh token is revoked server-side immediately (not just deleted client-side).
- Given an invalid, expired, or revoked token, when I call any protected endpoint, then I get a 401 with no data leaked.
- **Admin provisioning**: no open self-registration for `admin`. The first admin is created via a seed/CLI script; any additional admin is created by an existing admin through an authenticated invite — never via the public register endpoint.

### 4.2 Direct (1:1) Messaging
**As a** user, **I want** to message another user directly, **so that** we can have a private conversation.
- Given two registered users, when user A starts a conversation with user B, then a `direct` conversation is created (or the existing one is reused — no duplicate direct threads between the same two users).
- Given an open direct conversation, when user A sends a message, then user B sees it appear without refreshing the page.
- Given a direct conversation, when either user loads the conversation, then message history loads in order by `seq`, paginated (not the entire history in one payload).

### 4.3 Group / Broadcast Channels
**As a** user or admin, **I want** to create and message a group, **so that** multiple people can communicate together, and an admin can broadcast to a chosen set of users at once.

**Permissions (applies to both group and broadcast):**
- The conversation creator is its `owner`. Only the owner (or a global `admin`) can add/remove members, rename the conversation, or delete it.
- Regular members can leave voluntarily but cannot remove other members or rename/delete the conversation.
- Any **current** member can read the **full** message history from conversation creation — v1 does not implement partial history for late joiners.
- Attachment access follows message visibility: if a member can see the message, they can fetch its attachment. No separate attachment-level permission.

**Group-specific:**
- Given a user creates a group conversation with 3+ members, when any member sends a message, then all members receive it in real time.
- Given a group conversation, when the owner removes a member, then that member immediately stops receiving new messages and loses API access to the conversation.

**Broadcast-specific:**
- Given a user with role `admin`, when they create a `broadcast` conversation, then they explicitly select the member set (same `ConversationMember` model as groups) — broadcast does **not** mean "every registered user" by default.
- Given a broadcast conversation, when the owning admin posts a message, then all selected members receive it; non-admin members cannot post (read-only for them).
- Given a broadcast conversation, when the owning admin adds or removes members after creation, then membership updates take effect immediately (same as group membership changes).

### 4.4 File / Image Attachments
**As a** user, **I want** to attach a file or image to a message, **so that** I can share more than text.
- Given a message being composed, when I attach a file up to a defined max size (e.g. 20MB) of an allowed type (images, PDFs, common docs), then it uploads and is linked to the message.
- Given an uploaded file, when the server receives it, then it verifies the **actual file content** (magic bytes, not just the client-declared `Content-Type`) matches an allowed MIME type before accepting it.
- Given an accepted file, when it's stored, then it's saved under a randomized/opaque `storage_key` — the original filename is never used as (or trusted for) the storage path, only kept as sanitized display metadata.
- Given a message with an attachment, when another participant with conversation access requests it, then the backend verifies their membership and streams/serves it from storage — attachments are never reachable via a public or guessable URL.
- Given a file that exceeds the size limit or fails MIME verification, when I try to upload it, then the request is rejected with a clear error — no silent failure, no unrestricted file types.
- **Storage implementation**: build behind a small storage interface (`put`/`get`/`delete`) implemented with local disk for v1. No object-storage requirement now, but calling code must not assume "local disk" anywhere outside that one implementation, so swapping in an S3-compatible store later doesn't touch route/service code.
- **Retention**: no independent retention timer in v1 — an attachment lives as long as its parent message exists, and is removed only via cascade if its parent conversation is deleted.

### 4.5 Real-Time Delivery
**As a** user, **I want** new messages to appear live, **so that** I don't have to refresh.
- Given a user is connected via WebSocket and viewing a conversation, when a new message arrives for that conversation, then it renders within ~1 second without a page reload.
- Given a user's WebSocket connection drops, when it reconnects, then the client sends the highest `seq` it has seen per open conversation, and the server returns all messages with `seq` greater than that value for that conversation (REST backfill call, not replayed over the socket).
- Given a backfilled or live-delivered message, when the client receives it, then it dedupes by message `id` before rendering — a message must never be double-inserted even if it arrives twice (e.g. once via backfill, once via a race with the socket).

### 4.6 Unread State
**As a** user, **I want** to see which conversations have unread messages, **so that** I know where to look.
- Given a conversation, each member has a `last_read_seq` cursor (on `ConversationMember`).
- Given a user opens/views a conversation, when they reach the latest loaded message, then the client calls an explicit "mark read" endpoint that advances `last_read_seq` to the highest `seq` seen — this is a deliberate action, not inferred from every fetch.
- Given a conversation list view, when computing unread count for a conversation, then it is `count(messages where seq > member.last_read_seq)`.
- Given a new message arrives for a conversation the user is not currently viewing, when the client is notified (via WebSocket), then the unread count for that conversation updates without a full page reload.

## 5. Non-Functional Requirements

- **Security**: all endpoints except register/login/refresh require a valid access token; passwords never stored or logged in plaintext; refresh tokens stored server-side as hashes, never in plaintext; all input validated with Zod before touching the DB; basic rate limiting on auth endpoints.
- **Code quality**: strict TypeScript, no `any` without justification; keep route/service files small and modular — avoid single files growing past a few hundred lines by splitting by feature, not by growing one giant router or storage file.
- **Testing**: every story above needs at least one automated test proving its acceptance criteria pass, plus at least one test proving the stated error/edge case is handled correctly.
- **Portability**: no hardcoded ports/hosts/secrets — everything through environment variables, with a `.env.example` committed.
- **API design**: REST for CRUD (auth, conversations, messages, attachments, read-cursor updates), versioned under `/api/v1/`; WebSocket for the real-time event stream only (new-message and unread-count notifications), never as the source of truth for history.

## 6. Suggested Milestones

1. **M1 — Foundation**: repo scaffold, Docker Compose, auth (register/login, access + refresh tokens, logout/revocation, seeded first admin), empty conversation/message schema migrated.
2. **M2 — Direct messaging**: 1:1 conversations, message send/receive over REST, message history with pagination ordered by `seq`.
3. **M3 — Real-time**: WebSocket layer, live delivery for direct messages, seq-based reconnect/backfill with client-side dedupe.
4. **M4 — Groups & broadcast**: group creation/membership/permissions (owner vs member), admin-created broadcast with explicit member selection, read-only enforcement for non-admins.
5. **M5 — Attachments, unread state & polish**: file/image upload behind the storage interface, MIME verification, unread cursors and counts, test coverage pass, README + setup docs.

## 7. Out of Scope (v1)

- Message edit/delete (schema intentionally excludes `edited_at`/`deleted_at` for this pass)
- End-to-end encryption
- Mobile apps (web-responsive only)
- Push notifications outside the browser
- Integration with any external system — this app must run and be demoable entirely on its own
- Message search, reactions, threads/replies (fine as stretch goals, not required)
- Partial/late-join history restrictions (all current members see full history)
- Object-storage backend (local disk is fine behind the interface; see §4.4)

## 8. Definition of Done (per milestone)

- Code compiles with `tsc` under strict mode, `npm run lint` passes
- Automated tests pass for all stories in that milestone (happy path + at least one error case each)
- Feature runnable end-to-end locally via `docker compose up`
- Short demo (screen recording or live walkthrough) showing the acceptance criteria met
- README updated with any new setup steps

---
Questions on any requirement should come back before implementation starts, not after — treat the acceptance criteria above as the definition of "done," not a suggestion.
