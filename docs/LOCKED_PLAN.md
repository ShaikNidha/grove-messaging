# LOCKED PLAN — "Grove" Messaging Web Portal

Version 1.2 (locked) · Date: 2026-07-24 · Owner: Nidha
Basis: [messaging-app-requirements.md](messaging-app-requirements.md) v1.1 (all requirements treated as hard constraints)

> **v1.2 changelog (multi-agent revision pass):** A four-agent review (architecture, optimization, requirements-coverage/QA, competitor dossier) hardened the plan. Critical fix: the global `seq` commit-order race that could silently lose a message on reconnect backfill — closed with a per-conversation advisory lock (§B.3/§B.5/§B.10). Resolved the attachment upload contradiction (ride-along multipart model is canonical; standalone `POST /attachments` removed), wired physical blob deletion into conversation-delete (§4.4 retention now actually met), added the missing `direct_key` column, made email uniqueness case-insensitive, specified the admin-invite redemption flow, and closed the optimistic-send/WS-echo double-render race with a `clientMsgId`. Part C gained virtualization scroll-anchoring, the conversation-list last-message query, and measurement methods. Part D distinctions were honestly re-tiered (nine → three moat / two reinforcers / one default, two cut) and Google Chat + Twist added to the dossier. Part B.8 gained ~12 mandated error-path tests.
>
> **v1.1 changelog:** Part A palette re-verified with computed WCAG ratios. Four tokens that failed AA as originally specified were retuned — `text-muted` (olive-500 `#6B7A3F`→`#5E6B37`), the focus ring (`gold-400`→`gold-700 #856219`, was 2.01:1), dark `success`/`warning`/`info` (dedicated dark values added), and the unread-pill shape (→`gold-600`). Several inflated ratios corrected to their true computed values. The olive/cream/gold character is unchanged; one olive step retuned, `cream-500` + `gold-800` added.

> **What "locked" means here:** this document is the single source of truth for how the app runs, how it's optimized, and how it looks. The requirements doc defines *what* to build; this plan defines *how* — architecture, performance budgets, and a complete design system. Nothing in the requirements' security/permissions path is relaxed. Product name **"Grove"** is a working codename (olive grove → warm, cultivated, calm); swap freely without touching the plan.

---

## 0. Executive Summary

Grove is a standalone, internal-pilot messaging portal: 1:1 DMs, group channels, admin broadcast channels, secure attachments, and real-time delivery — its own DB, auth, and deployable service. This plan locks three things the requirements doc deliberately leaves open:

1. **Look & feel** — a premium, warm design system built on **olive green + creamy white + a scarce golden "dazzle" accent**, unoccupied territory versus every reference product (Slack/Discord/Teams/WhatsApp/Telegram).
2. **Architecture** — a feature-modular TypeScript monorepo exactly on the mandated stack, with a permission model and attachment-security path that are genuinely hardened.
3. **Performance** — concrete budgets (Telegram-grade perceived speed) with an indexing and caching plan tied to this app's real hot paths (unread counts, seq pagination, WebSocket fan-out).

**Differentiation thesis (locked):** keep every reflex users already have (Enter-to-send, bold unreads, ⌘K switcher, hover actions, drag-drop files) so the app needs zero training — then skin it as *"the calm, premium company channel: a warm olive-and-cream room where everyday chat feels effortless and official word arrives like a letter, not a ping."*

---

# PART A — DESIGN SYSTEM (LOCKED)

The whole aesthetic rests on one rule: **cream is the canvas, olive is the chrome, gold is the action.** Gold is never decorative filler — it appears only on primary actions and on the unread "gold thread." Its scarcity is what reads as premium. This is the single biggest visual differentiator: all five reference products smear their brand color everywhere.

## A.1 Color Tokens

All values are sRGB hex. Every text/background pairing below has been checked for WCAG 2.1; computed ratios are stated. Body text targets ≥ 4.5:1, large text / UI components ≥ 3:1.

### Olive scale (primary / chrome)
| Token | Hex | Use |
|---|---|---|
| `olive-50`  | `#F4F5EE` | subtle olive-tinted surface |
| `olive-100` | `#E6E9D8` | hover on cream surfaces |
| `olive-200` | `#CED4B4` | borders on olive surfaces |
| `olive-300` | `#B0BA88` | disabled olive text |
| `olive-400` | `#8B9A5B` | decorative/disabled icons only (2.84:1 — never functional icons) |
| `olive-500` | `#5E6B37` | **retuned** (was `#6B7A3F`, which failed AA); powers `text-muted` at 5.36:1 |
| `olive-600` | `#556B2F` | **brand olive** (sidebar base) |
| `olive-700` | `#44562A` | sidebar gradient bottom, pressed |
| `olive-800` | `#333F20` | deep olive, dark-mode surface |
| `olive-900` | `#232B16` | dark-mode background |
| `olive-950` | `#161C0E` | darkest, dark-mode base |

### Cream scale (canvas / surfaces)
| Token | Hex | Use |
|---|---|---|
| `cream-50`  | `#FDFBF6` | app background (lightest) |
| `cream-100` | `#FAF6EE` | **primary canvas** (message area) |
| `cream-200` | `#F3ECDD` | raised surface / own-DM bubble |
| `cream-300` | `#E8DEC8` | hairline borders, dividers on cream |
| `cream-400` | `#D9CBAC` | own-DM-bubble border / soft outline |
| `cream-500` | `#C7B48C` | **new** — stronger dividers where cream-400 is too faint |

### Gold scale (accent / action — used sparingly)
| Token | Hex | Use |
|---|---|---|
| `gold-300` | `#E7C766` | shine highlight stop |
| `gold-400` | `#D8AF3C` | gradient top |
| `gold-500` | `#C69A2E` | **primary gold** (button base, unread pill) |
| `gold-600` | `#A87F22` | gradient bottom, hover, **light unread-pill fill** (3.40:1 shape) |
| `gold-700` | `#856219` | pressed, gold text on cream (5.18:1), **light focus ring** (5.40:1) |
| `gold-800` | `#6B4F14` | **new** — gold text needing full body contrast on cream (~7:1) |

### Semantic tokens

**Light mode (default):**
| Semantic | Value | Notes / contrast |
|---|---|---|
| `background` | `cream-50` `#FDFBF6` | app frame |
| `surface` | `cream-100` `#FAF6EE` | cards, message area |
| `surface-raised` | `#FFFFFF` | modals, popovers |
| `border` | `cream-300` `#E8DEC8` | 1px hairlines (decorative, contrast-exempt) |
| `border-strong` | `#768348` | **field/input boundary** → on cream-100 **3.81:1** ✅ UI |
| `text-primary` | `#232B16` (olive-900) | on cream-100 → **13.64:1** ✅ |
| `text-secondary` | `#44562A` (olive-700) | on cream-100 → **7.46:1** ✅ |
| `text-muted` | `#5E6B37` (olive-500) | on cream-100 → **5.36:1** ✅ (timestamps, meta) |
| `icon-default` | `#556B2F` (olive-600) | on cream-100 → **5.52:1** ✅ (functional icons) |
| `text-on-olive` | `cream-50` `#FDFBF6` | on olive-600 → **5.75:1** ✅ (sidebar text) |
| `text-on-gold` | `#161C0E` (olive-950) | on gold-500 → **6.68:1** ✅ (button label) |
| `accent` | `gold-500` `#C69A2E` | actions |
| `unread-pill` | bg `gold-600` `#A87F22` + text `#161C0E` | shape **3.40:1** ✅, numeral **6.68:1** ✅ |
| `focus-ring` | `gold-700` `#856219` | on cream → **5.40:1** ✅ (bright gold-400 only reaches 2.01:1 — fails) |
| `success` | `#5B7A3A` sage | on cream → **4.54:1** ✅ |
| `warning` | `#946015` amber | on cream → **~4.6:1** ✅ (darkened from `#B7791F`, which failed body at 3.38) |
| `danger` | `#A6432E` terracotta | on cream → **5.62:1** ✅ (errors, never red) |
| `info` | `#4A6670` slate-teal | on cream → **5.69:1** ✅ |

**Dark mode** (deep olive-charcoal, cream text, gold unchanged as accent):
| Semantic | Value | Contrast |
|---|---|---|
| `background` | `olive-950` `#161C0E` | |
| `surface` | `olive-900` `#232B16` | |
| `surface-raised` | `olive-800` `#333F20` | |
| `border` | `#3D4A28` | decorative, contrast-exempt |
| `border-strong` | `#6E8349` | field boundary → on olive-900 **3.50:1** ✅ |
| `text-primary` | `cream-100` `#FAF6EE` | on olive-900 → **13.64:1** ✅ |
| `text-secondary` | `#CED4B4` (olive-200) | on olive-900 → **9.59:1** ✅ |
| `text-muted` | `#8B9A5B` (olive-400) | on olive-900 → **4.81:1** ✅ |
| `accent` | `gold-400` `#D8AF3C` | on olive-900 → **7.08:1** ✅ (brighter gold reads better on dark) |
| `text-on-gold` | `#161C0E` | on gold-400 → **8.39:1** ✅ |
| `focus-ring` | `gold-400` `#D8AF3C` | on olive-900 → **7.08:1** ✅ |
| `unread-pill` | bg `gold-400` + text `#161C0E` | shape **7.08:1** ✅ |
| `success` | `#8FB56A` | on olive-900 → **6.29:1** ✅ (light value would fail at 3.00) |
| `warning` | `#E0A93F` | on olive-900 → **6.94:1** ✅ (light value would fail at 4.04) |
| `danger` | `#E08267` | on olive-900 → **5.29:1** ✅ |
| `info` | `#86AEBC` | on olive-900 → **6.16:1** ✅ (light value would fail badly at 2.40) |

Color-blind safety: unread state is **never encoded by hue alone** — it always pairs gold with a **weight change (bold) + a shape (left-edge thread bar / count pill)**. Deuteranopia/protanopia users still parse bold + bar + numeral.

## A.2 The Golden Dazzle Button (signature CTA)

Primary actions only (Send, Create, Confirm, Invite). Everything else is a quiet olive/ghost button.

- **Base:** linear-gradient 180° from `gold-400 #D8AF3C` → `gold-600 #A87F22`; label `#232B16` weight 600; radius `10px` (`rounded-[10px]`); padding `10px 18px`.
- **Elevation:** `shadow: 0 1px 0 rgba(255,255,255,.45) inset, 0 2px 6px rgba(134,98,25,.35)` — inset top highlight gives the metallic "coin" edge.
- **Dazzle (shine sweep):** a diagonal specular streak crossing the button on hover, and once on mount. Implemented as a `::before` overlay: `linear-gradient(115deg, transparent 30%, rgba(255,255,255,.55) 48%, transparent 66%)`, `background-size:250% 100%`, animated `background-position` from `120%` to `-30%`.
  ```css
  @keyframes dazzle { from { background-position: 120% 0; } to { background-position: -30% 0; } }
  .btn-gold::before { content:""; position:absolute; inset:0; border-radius:inherit;
    background:linear-gradient(115deg,transparent 30%,rgba(255,255,255,.55) 48%,transparent 66%);
    background-size:250% 100%; background-position:120% 0; pointer-events:none; }
  .btn-gold:hover::before { animation: dazzle .9s ease-out; }
  @media (prefers-reduced-motion: reduce){ .btn-gold:hover::before{ animation:none; } }
  ```
- **States:** `hover` → gradient shifts one stop darker + dazzle sweep + `translateY(-1px)`; `active` → gradient `gold-500→gold-700`, `translateY(0)`, inset shadow only; `focus-visible` → **`gold-700 #856219` ring** (5.40:1 on cream — bright gold-400 fails at 2.01:1) 2px + 2px offset, keyboard only, plus dazzle sweep; `disabled` → desaturate to `#C9BE9A`, no shine, `cursor:not-allowed`, opacity .7; `loading` → label→spinner, shimmer paused, width locked (no reflow), `aria-busy`.
- **Reduced motion:** the sweep is disabled; the static inset highlight remains so the button still reads as "the gold one."

## A.3 Typography

Editorial pairing — no messaging app dares a serif for titles; it reads "private members' club." All free / self-hostable (bundled, not CDN — CSP-safe and fast).

- **Display / titles / broadcast headlines:** **Fraunces** (variable serif, optical size + soft weight). Used for conversation titles, channel headers, broadcast announcement headings, empty-state lines.
- **Body / UI:** **Inter** (variable). All message text, controls, labels.
- **Mono:** **JetBrains Mono** — inline code, timestamps in dense mode, IDs.

**Type scale** (Tailwind mapping; rem @ 16px root, line-height / tracking):
| Token | Size | LH | Weight | Tracking | Face |
|---|---|---|---|---|---|
| `display` | 2.0rem/32px | 1.15 | 560 | -0.01em | Fraunces |
| `title` | 1.375rem/22px | 1.25 | 540 | -0.005em | Fraunces |
| `heading` | 1.0rem/16px | 1.4 | 640 | 0 | Inter |
| `body` | 0.9375rem/15px | 1.55 | 440 | 0 | Inter |
| `body-sm` | 0.8125rem/13px | 1.5 | 440 | 0 | Inter |
| `meta` | 0.75rem/12px | 1.4 | 500 | 0.01em | Inter |
| `mono` | 0.8125rem/13px | 1.5 | 440 | 0 | JetBrains Mono |

Loading: `font-display: swap`, preload the two most-used weights (Inter 440, Fraunces 540) as `.woff2` subsets (Latin), everything else lazy.

## A.4 Spacing, Radius, Elevation, Motion

- **Spacing** (4px base): `0.5=2, 1=4, 2=8, 3=12, 4=16, 5=20, 6=24, 8=32, 12=48`. Message rows use `12/16`; sidebar items `8/12`.
- **Radius:** `sm 6` (chips, badges), `md 10` (buttons, inputs, bubbles), `lg 14` (cards, modals), `full` (avatars, pills).
- **Elevation:** `e0` none (flat rows); `e1 0 1px 2px rgba(35,43,22,.06)` (raised surface); `e2 0 4px 12px rgba(35,43,22,.10)` (popover/modal); `e-gold` (button, above).
- **Motion:** durations `fast 120ms`, `base 180ms`, `slow 260ms`; easing `standard cubic-bezier(.2,0,0,1)`, `emphasized cubic-bezier(.2,0,0,1.2)` for the message-arrive pop. All transitions respect `prefers-reduced-motion`.

## A.5 Component Design Language

- **App shell:** three zones — thin olive **sidebar** (olive-600→olive-700 vertical gradient), cream **conversation column**, cream **message area**. Gold hairline (`1px gold-500 @ 40% alpha`) separates sidebar from content — the "gold thread" divider.
- **Conversation list item** (WhatsApp/Telegram anatomy, per dossier §1): avatar (rounded-full) · name (Inter 500) · last-message preview (text-muted, truncate) · relative time (meta) · **unread**: name goes bold + gold count pill (right) + 3px gold left-edge thread bar. `#` glyph prefixes group/broadcast; broadcast also gets a small gold megaphone.
- **Message bubble — hybrid layout (locked):**
  - *DMs:* soft bubble-lite, no tails. Own = `cream-200` fill **+ 1px `cream-400` border**, right-aligned; other = `#FFFFFF` fill **+ 1px `border` hairline**, left-aligned. (Borders are load-bearing: bare fills sit at ~1.08:1 vs the cream canvas and are invisible without them.) Delivery tick (from `last_read_seq`) in gold when read.
  - *Group/broadcast channels:* flat Slack-style rows (avatar + name + timestamp on first of a run; consecutive same-sender within 5 min collapse, hover reveals timestamp). Denser, more scannable.
- **Broadcast announcement (signature):** admin broadcast messages render as **cream letterhead cards** — olive top rule, gold megaphone seal, Fraunces heading, sender title, larger body. This is the feature made visible; reference products bury broadcast in config.
- **Composer:** cream input, olive focus border → gold focus ring; `+` attach; **golden dazzle Send**; Enter sends / Shift+Enter newline; drag-drop + paste-to-attach with pre-send thumbnail chips (filename + size + remove ×).
- **Avatars:** deterministic olive-tint background from user id hash + initials in cream; online dot sage.
- **Unread "gold thread" system (unified motif):** left-edge bar (sidebar) → count pill → in-stream **"New messages"** gold stitch divider → gold dot on favicon/tab title. One metaphor everywhere: *follow the gold thread to what's new.*
- **Empty states:** Fraunces line + calm copy ("Nothing new — enjoy the quiet."). **Toasts:** cream card, e2, olive text, gold left bar for success. **Modals:** surface-raised, lg radius, e2, olive scrim @ 55%. **Skeletons:** cream-200 shimmer (reduced-motion → static cream-200 blocks).
- **Microcopy tone (locked):** warm, brief, calm. "You're all caught up." · broadcast sent → "Delivered quietly to 24 people." · never jokey (Slack), never bureaucratic (Teams).

## A.6 Tailwind config (`theme.extend`)

```js
// tailwind.config.ts (excerpt) — palette + fonts + shadows
export default {
  darkMode: 'class',
  theme: { extend: {
    colors: {
      olive: {50:'#F4F5EE',100:'#E6E9D8',200:'#CED4B4',300:'#B0BA88',400:'#8B9A5B',
             500:'#5E6B37',600:'#556B2F',700:'#44562A',800:'#333F20',900:'#232B16',950:'#161C0E'},
      cream: {50:'#FDFBF6',100:'#FAF6EE',200:'#F3ECDD',300:'#E8DEC8',400:'#D9CBAC',500:'#C7B48C'},
      gold:  {300:'#E7C766',400:'#D8AF3C',500:'#C69A2E',600:'#A87F22',700:'#856219',800:'#6B4F14'},
      // semantic tokens as CSS vars → light/dark swap without JS (see :root / .dark block below)
      bg:'var(--bg)', surface:'var(--surface)', 'surface-raised':'var(--surface-raised)',
      border:'var(--border)', 'border-strong':'var(--border-strong)',
      'text-primary':'var(--text-primary)', 'text-secondary':'var(--text-secondary)', 'text-muted':'var(--text-muted)',
      accent:'var(--accent)', 'focus-ring':'var(--focus-ring)',
      success:'var(--success)', warning:'var(--warning)', danger:'var(--danger)', info:'var(--info)',
    },
    fontFamily: {
      display:['Fraunces','ui-serif','Georgia','serif'],
      sans:['Inter','ui-sans-serif','system-ui','sans-serif'],
      mono:['"JetBrains Mono"','ui-monospace','monospace'],
    },
    boxShadow: {
      e1:'0 1px 2px rgba(35,43,22,.06)',
      e2:'0 4px 12px rgba(35,43,22,.10)',
      gold:'inset 0 1px 0 rgba(255,255,255,.45), 0 2px 6px rgba(134,98,25,.35)',
    },
    borderRadius:{ sm:'6px', md:'10px', lg:'14px' },
    transitionTimingFunction:{ standard:'cubic-bezier(.2,0,0,1)', emphasized:'cubic-bezier(.2,0,0,1.2)' },
  }},
}
```
```css
/* semantic layer — light default, dark via .dark (future themes remap the same vars, no JS) */
:root{
  --bg:#FDFBF6; --surface:#FAF6EE; --surface-raised:#FFFFFF;
  --border:#E8DEC8; --border-strong:#768348;
  --text-primary:#232B16; --text-secondary:#44562A; --text-muted:#5E6B37;
  --accent:#C69A2E; --focus-ring:#856219;
  --success:#5B7A3A; --warning:#946015; --danger:#A6432E; --info:#4A6670;
}
.dark{
  --bg:#161C0E; --surface:#232B16; --surface-raised:#333F20;
  --border:#3D4A28; --border-strong:#6E8349;
  --text-primary:#FAF6EE; --text-secondary:#CED4B4; --text-muted:#8B9A5B;
  --accent:#D8AF3C; --focus-ring:#D8AF3C;
  --success:#8FB56A; --warning:#E0A93F; --danger:#E08267; --info:#86AEBC;
}
```

## A.7 Accessibility (locked requirements)

- Every interactive element has a `focus-visible` ring (2px + 2px offset) using `--focus-ring`: **`#856219` on light (5.40:1)**, `gold-400` on dark (7.08:1). Focus never removed, only restyled. (This corrects the original spec's `gold-400` ring, which failed WCAG 2.2 §2.4.11 at 2.01:1 on cream.)
- All text pairings meet AA on **computed** ratios (§A.1); non-text UI (`border-strong`, functional icons via `icon-default`, focus, unread-pill shape) meets 3:1. `warning` is restricted to large-text/icon use on light unless the darkened `#946015` is used; `olive-400` is decorative-only (2.84:1), never a functional icon.
- Unread/status **never hue-only**: unread = bold weight + gold left-edge bar + count pill (three cues); read-tick = shape; online = dot + ring/notch; status toasts = semantic color + icon + text label. Parses under deuteranopia/protanopia/tritanopia.
- `prefers-reduced-motion` disables dazzle sweep, message-arrive pop, and skeleton shimmer; static equivalents remain. Honor `forced-colors: active` (map to system colors; keep the gold button legible with a `ButtonText` border) and `prefers-reduced-transparency` (solid modal scrim).
- Interactive targets ≥ 44×44 (exceeds WCAG 2.2 §2.5.8); the attachment remove-× gets an expanded hit area.
- Full keyboard model: `⌘/Ctrl+K` quick switcher, `Esc` dismisses topmost layer (never loses composer draft), arrow-key list nav, `Enter`/`Shift+Enter` send semantics — all per dossier §2 muscle-memory table.

---

# PART B — ARCHITECTURE (LOCKED)

Stack is fixed by requirements §2 and not re-litigated. This section defines structure, schema, API, real-time protocol, and the security path.

## B.1 Monorepo layout

```
grove/
├─ docker-compose.yml            # postgres + backend + frontend, healthchecks
├─ .env.example                  # every var documented, no secrets committed
├─ package.json                  # workspaces: backend, frontend
├─ backend/
│  ├─ src/
│  │  ├─ app.ts                  # express app assembly (no listen)
│  │  ├─ server.ts               # http + ws bootstrap, listen
│  │  ├─ env.ts                  # Zod-validated process.env
│  │  ├─ db/  schema.ts migrate.ts client.ts
│  │  ├─ middleware/  requireAuth.ts validate.ts rateLimit.ts error.ts
│  │  ├─ lib/  jwt.ts password.ts cookies.ts ids.ts
│  │  ├─ storage/  StorageProvider.ts localDisk.ts index.ts   # put/get/delete iface
│  │  ├─ realtime/  hub.ts protocol.ts auth.ts                # ws layer
│  │  └─ features/
│  │     ├─ auth/        routes.ts service.ts schemas.ts
│  │     ├─ users/       routes.ts service.ts schemas.ts
│  │     ├─ conversations/ routes.ts service.ts members.service.ts schemas.ts
│  │     ├─ messages/    routes.ts service.ts schemas.ts
│  │     └─ attachments/ routes.ts service.ts mime.ts schemas.ts
│  ├─ scripts/  seed-admin.ts
│  └─ tests/  (Vitest unit + supertest integration, mirrors features/)
└─ frontend/
   └─ src/
      ├─ main.tsx  App.tsx  router.tsx
      ├─ lib/  api.ts queryClient.ts ws.ts auth-context.tsx
      ├─ components/ui/   (shadcn/Radix primitives, themed)
      └─ features/
         ├─ auth/      pages, hooks, forms
         ├─ conversations/  list, create, membership UI
         ├─ messages/  thread, composer, message-row, backfill hook
         ├─ attachments/  upload, thumbnail, download
         └─ realtime/  useSocket, event handlers
```

`.env.example` (keys): `DATABASE_URL`, `PORT`, `NODE_ENV`, `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL=30m`, `REFRESH_TTL_DAYS=30`, `COOKIE_DOMAIN`, `COOKIE_SECURE=true`, `CORS_ORIGIN`, `MAX_UPLOAD_BYTES=20971520`, `STORAGE_DIR=./data/attachments`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `WS_HEARTBEAT_MS=30000`, `RATE_LIMIT_AUTH=10/min`.

## B.2 Backend layering

`route → validate(Zod) → service → repository(Drizzle)`. Routes are thin (parse + delegate + shape response). Services hold business rules + permission checks. Middleware chain per protected route: `requireAuth` (verify access JWT, attach `req.user`) → `validate(schema)` (body/query/params) → handler → central `error` middleware (maps typed errors → status, never leaks internals). Auth endpoints additionally pass through `rateLimit`. The `StorageProvider` interface (`put/get/delete`) is constructed once at bootstrap (local-disk impl) and injected into the attachments service — no route/service references disk directly, so S3 swap touches one file.

## B.3 Drizzle schema (all 6 entities)

```ts
// db/schema.ts
export const roleEnum = pgEnum('role', ['user','admin']);
export const convTypeEnum = pgEnum('conv_type', ['direct','group','broadcast']);
export const memberRoleEnum = pgEnum('member_role', ['member','owner']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: roleEnum('role').notNull().default('user'),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
}, t => ({ emailUq: uniqueIndex('users_email_uq').on(sql`lower(${t.email})`) }));
// email is normalized (trim + lowercase) in the auth service before every insert/lookup,
// and uniqueness is enforced case-insensitively — Sahith@x.com and sahith@x.com are ONE account.

export const conversations = pgTable('conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  type: convTypeEnum('type').notNull(),
  name: text('name'),                                  // nullable for direct
  createdBy: uuid('created_by').notNull().references(()=>users.id),  // RESTRICT (no user-deletion path in v1 — intentional)
  directKey: text('direct_key'),                       // 'minUuid:maxUuid' for direct; NULL for group/broadcast
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
}, t => ({
  // race-proof create-or-reuse for direct threads (§4.2): concurrent creates collide here,
  // the loser catches the unique violation and re-selects the existing row.
  directKeyUq: uniqueIndex('conv_direct_key_uq').on(t.directKey).where(sql`direct_key IS NOT NULL`),
}));

export const conversationMembers = pgTable('conversation_members', {
  conversationId: uuid('conversation_id').notNull().references(()=>conversations.id,{onDelete:'cascade'}),
  userId: uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  joinedAt: timestamp('joined_at',{withTimezone:true}).notNull().defaultNow(),
  role: memberRoleEnum('role').notNull().default('member'),
  lastReadSeq: bigint('last_read_seq',{mode:'number'}).notNull().default(0),
}, t => ({
  pk: primaryKey({columns:[t.conversationId,t.userId]}),
  byUser: index('cm_user_idx').on(t.userId),           // "my conversations"
}));

export const messages = pgTable('messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  conversationId: uuid('conversation_id').notNull().references(()=>conversations.id,{onDelete:'cascade'}),
  senderId: uuid('sender_id').notNull().references(()=>users.id),  // RESTRICT — no user-deletion path in v1
  body: text('body'),                                  // nullable if attachment-only
  seq: bigserial('seq',{mode:'number'}).notNull(),     // GLOBALLY monotonic (bigserial ⇒ already unique)
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
}, t => ({
  convSeq: index('msg_conv_seq_idx').on(t.conversationId, t.seq),  // history + backfill + unread; ALSO the only seq index needed
  // (dropped the redundant global-unique index on seq: bigserial is already unique at generation,
  //  no query filters seq globally, and it was pure write-amplification on the hottest insert path.)
}));

export const refreshTokens = pgTable('refresh_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(()=>users.id,{onDelete:'cascade'}),
  tokenHash: text('token_hash').notNull(),             // sha-256 of token, never plaintext
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
  expiresAt: timestamp('expires_at',{withTimezone:true}).notNull(),
  revokedAt: timestamp('revoked_at',{withTimezone:true}),
}, t => ({ byHash: index('rt_hash_idx').on(t.tokenHash), byUser: index('rt_user_idx').on(t.userId) }));

export const attachments = pgTable('attachments', {
  id: uuid('id').primaryKey().defaultRandom(),
  messageId: uuid('message_id').notNull().references(()=>messages.id,{onDelete:'cascade'}),
  storageKey: text('storage_key').notNull(),           // opaque, server-generated
  originalFileName: text('original_file_name').notNull(), // sanitized, display only
  mimeType: text('mime_type').notNull(),               // server-verified
  sizeBytes: bigint('size_bytes',{mode:'number'}).notNull(),
  createdAt: timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
}, t => ({ byMessage: index('att_msg_idx').on(t.messageId) }));
```

**Rationale — global bigserial seq + per-conversation ordering lock (CRITICAL):** the requirement says globally monotonic. A single global sequence guarantees strict ordering and makes reconnect backfill trivial (`seq > client_max`). It is *not* gapless per-conversation (permanent numbering gaps are fine; ordering is preserved).

**But naive bigserial has a message-losing race.** `seq` is assigned at INSERT but rows only become visible at COMMIT. Two concurrent senders in the *same* conversation can take `seq=100` (T1) and `seq=101` (T2); if T2 commits first, a client can record high-water `101` while `100` is still uncommitted. If that client then disconnects before `100`'s post-commit WS event, its backfill call `…/backfill?after_seq=101` will **never** return `100` — a permanently lost message, breaking the §4.5 backfill contract. To close this, the message-insert transaction takes a **per-conversation advisory lock** so that *within a conversation, seq order == commit/visibility order*:
```sql
-- inside the message-create transaction, before INSERT:
SELECT pg_advisory_xact_lock(hashtextextended(conversation_id::text, 0));
-- INSERT (seq assigned) → COMMIT releases the lock
```
Because backfill is always per-conversation (§4.5), a client can never observe a higher committed seq while a lower one in the same conversation is still in flight. Global monotonicity is preserved; only harmless permanent gaps remain. Cross-conversation ordering is irrelevant to any client view.

## B.4 REST API surface — `/api/v1/`

All non-auth routes require a valid access token. All bodies/queries Zod-validated. Errors: `400` validation, `401` unauthenticated, `403` forbidden (member/permission), `404` not-found (also used to avoid leaking existence), `409` conflict, `413` payload too large, `415` unsupported media, `429` rate-limited.

**Auth**
- `POST /auth/register` — `{name,email,password}` → creates `role:user` only; returns access token, sets refresh cookie. `409` on dup email (case-insensitive). **Rate-limited.**
- `POST /auth/login` — `{email,password}` → access token + rotating refresh cookie. **Rate-limited.**
- `POST /auth/refresh` — reads httpOnly refresh cookie → new access token, rotates refresh (old `revoked_at` set). `401` if missing/expired/revoked. **Rate-limited.**
- `POST /auth/logout` — revokes current refresh server-side, clears cookie.
- `GET  /auth/me` — current user profile.
- `POST /admin/invites` — **admin only** — `{email,name}` → creates a `users` row with `role:admin` and a **one-time, expiring set-password token** (stored hashed); returns the redemption link. Does not set a password directly.
- `POST /admin/invites/redeem` — public-with-token — `{token, password}` → the invitee sets their password and receives an access token + refresh cookie. This is the *only* way (besides the CLI seed) an `admin` account becomes usable; public `/auth/register` can never mint `admin`.

**Users**
- `GET /users?query=` — search for starting DMs (paginated, minimal fields).

**Conversations**
- `POST /conversations/direct` — `{userId}` → **create-or-reuse** the single direct thread between the pair (unique-pair guarantee, §B.9). `200` reuse / `201` new.
- `POST /conversations/group` — `{name, memberIds[]}` → creator = `owner`.
- `POST /conversations/broadcast` — **admin only** — `{name, memberIds[]}` explicit set (not "everyone").
- `GET  /conversations` — my conversations + unread counts (single aggregated query, §C.2).
- `GET  /conversations/:id` — metadata + members (must be member).
- `PATCH /conversations/:id` — rename (owner or global admin).
- `DELETE /conversations/:id` — delete (owner or global admin). This is a **service operation, not a raw SQL cascade**: it first `SELECT`s every descendant `attachments.storage_key`, then deletes the conversation (DB `ON DELETE CASCADE` clears member/message/attachment *rows*), then calls `storage.delete(key)` for each key (best-effort, failures logged, non-fatal). DB cascade alone leaves orphaned blobs on disk — physical deletion must be explicit (§4.4 retention).
- `POST /conversations/:id/members` — add (owner/admin).
- `DELETE /conversations/:id/members/:userId` — remove (owner/admin); self = leave (member).

**Messages**
- `POST /conversations/:id/messages` — **`multipart/form-data`**: text field `body?` + optional `clientMsgId` (uuid) + up to 5 file parts (≤ `MAX_UPLOAD_BYTES` each). Must be member; **broadcast: sender must have role `admin`** (owner or any global admin) — all non-admin members are read-only (`403`). In one transaction the server magic-byte-verifies each file (§B.6), `storage.put`s it, inserts the message (seq), and inserts attachment rows with `message_id`. There is **no** standalone `POST /attachments` — attachments are created *with* their message, so `attachment.message_id` is always `NOT NULL` (see §B.9). Validation (Zod): `body` trimmed ≤ 4000 chars; **a message must carry non-empty `body` OR ≥1 file** (`refine` — empty messages `400`). Echoes `clientMsgId` back and in the WS `new-message` frame. Emits WS `new-message`. `413`/`415` on file violations.
- `GET  /conversations/:id/messages?before_seq=&limit=` — history, `ORDER BY seq DESC`. `before_seq` optional (omit → newest page); `limit` `z.coerce.number().int().min(1).max(50).default(30)` (hard cap prevents full-dump, §4.2); next cursor = min `seq` returned. History is scoped **only** by `conversation_id` + `seq`, never by the requester's `joined_at` — any current member reads the full history from conversation creation (§4.3; no partial/late-join history in v1).
- `GET  /conversations/:id/messages/backfill?after_seq=` — reconnect backfill (REST, not socket); `after_seq` `int ≥ 0`, `limit` capped as above.
- `POST /conversations/:id/read` — `{seq}` → advances `last_read_seq` to `GREATEST(current, seq)` (never regresses). Emits WS `unread-update` to that user's other sockets.

**Attachments**
- (No upload endpoint — files ride the multipart message-send above; see §B.9 for why.)
- `GET  /attachments/:id` — membership-checked stream from storage (JOIN attachment→message→member); non-member → uniform **404** (no existence oracle, §B.9); never a public/guessable URL; sets `X-Content-Type-Options: nosniff` and `Content-Disposition` with sanitized filename.

## B.5 WebSocket protocol (`ws`, real-time stream only)

- **Connect/auth (locked):** client passes the access token via the **`Sec-WebSocket-Protocol` header** on the upgrade request; the server verifies the JWT *during the HTTP upgrade* and rejects with close code `4401` before completing the handshake on failure. **No token in the query string** (it would leak into access logs). The socket is never trusted as source of truth for history.
- **Hub state:** in-memory `Map<userId, Set<WebSocket>>`. On new message, service looks up conversation members → fans out only to connected member sockets. One socket per client multiplexes all conversations.
- **Server→client events** (all carry the full render payload so the client never refetches):
  - `new-message` `{conversationId, message:{id, clientMsgId?, senderId, body, seq, createdAt, attachments}}` — `clientMsgId` echoes the sender's optimistic id so their own echo reconciles in place instead of double-inserting (see §C.1).
  - `unread-update` `{conversationId, unread}`
  - `membership-changed` `{conversationId, action:'added'|'removed'|'renamed'|'deleted', userId?}` — a removed member's future events stop immediately (removed from member lookup) and the client drops the conversation.
- **Client→server:** nothing over the socket except protocol pong; all writes go over REST.
- **Reconnect flow (locked, per requirements §4.5):** on reconnect, client sends highest `seq` seen per open conversation → calls REST `…/backfill?after_seq=` → merges results → **dedupes by message `id`** before render (guards the backfill/live race). No history replayed over the socket. The per-conversation seq lock (§B.3) guarantees backfill can never skip an in-flight lower seq.
- **Reliability:** 30s **protocol-level** `ping()`/`on('pong')` with an `isAlive` flag swept each interval (no JSON parse per heartbeat); dead-socket sweep; jittered exponential reconnect backoff (client) to prevent reconnect storms; `4401` close on token expiry tells the client to refresh-then-reconnect (not blind retry).

## B.6 Auth & security path (hardened — no hand-waving)

- **Access token:** JWT, ~30 min TTL, `JWT_ACCESS_SECRET`, carries `sub`, `role`. Verified by `requireAuth` on every protected route + WS upgrade.
- **Refresh token:** opaque random 256-bit; stored **only** as httpOnly + Secure + SameSite=Strict cookie (Path `/api/v1/auth`); server keeps **sha-256 hash** in `refresh_tokens`; rotated on every refresh (old row's `revoked_at` set); logout revokes server-side immediately. Never in localStorage or JS-readable state.
- **Reuse detection (locked, pilot-scoped):** presenting an already-revoked refresh token → revoke **all** of the user's active tokens (`UPDATE … WHERE user_id = ? AND revoked_at IS NULL`) and return 401 — i.e. reuse logs the user out of every session (forced re-login). This is the simple, strong containment; it needs no `replaced_by_id`/`family_id` columns (per-family revocation is deliberately *not* built for the pilot). The schema has no rotation-chain column by design.
- **Passwords:** bcrypt (cost 12); never logged; never returned.
- **Admin provisioning:** first admin via `scripts/seed-admin.ts` (reads `SEED_ADMIN_*`); further admins only via authenticated `POST /admin/invites` + `…/redeem`. Public register can only mint `user`.
- **Role freshness:** admin-gated mutations (create broadcast, invite, delete/rename) **re-read the current role from the DB**, not just the ~30-min JWT `role` claim — so a demoted admin loses power immediately, not up to a token TTL later.
- **Permission matrix (locked):**
  | Action | member | owner | global admin | broadcast non-admin |
  |---|---|---|---|---|
  | read history / fetch attachment | ✅ (if member) | ✅ | ✅ | ✅ (read) |
  | post message | ✅ | ✅ | ✅ (role `admin`) | ❌ (read-only) |
  | add/remove member, rename, delete | ❌ | ✅ | ✅ | ❌ |
  | leave (remove self) | ✅ | ✅ | ✅ | ✅ |
  | create broadcast | ❌ | — | ✅ | — |

  Broadcast posting is gated on **role `admin`** (the owning admin *or* any global admin), not "only the owning admin" — a legitimate global admin must not be 403'd.
- **Owner-leaves rule:** an owner may not `leave` a group/broadcast while others remain; they must either delete it or transfer ownership (v1: leaving promotes the earliest-joined member to `owner`). Prevents orphaned conversations.
- **Attachment security:** (1) size gate before parse; (2) **magic-byte sniff** (`file-type`) must match the allow-list — client `Content-Type` ignored for the decision, the *sniffed* MIME is what's persisted and later served; (3) stored under server-generated opaque `storageKey`, original filename sanitized and kept as display metadata only; (4) download route re-checks membership and streams from the storage provider (`nosniff`) — attachments never at a public/guessable path; (5) **cross-resource ordering** — `storage.put` under an opaque key first, then the DB transaction; if the tx fails, `storage.delete` the blob before returning, so there is never a stored blob without a committed row nor a row without a blob; (6) **cascade cleanup** — conversation-delete removes every descendant blob via `storage.delete` (see `DELETE /conversations/:id`), so §4.4 retention is met physically, not just at the row level.
- **Transport/validation:** all input Zod-validated pre-DB; rate limiting on `login`/`register`/`refresh`; CORS locked to `CORS_ORIGIN`; helmet headers; no secrets/ports/hosts hardcoded (all via env, `.env.example` committed).

## B.7 Docker Compose

Services: `db` (postgres:16, volume `pgdata`, healthcheck `pg_isready`), `backend` (depends_on db healthy; runs migrate then start; mounts `STORAGE_DIR` volume), `frontend` (Vite build served static / dev server). `docker compose up` brings the whole stack up per requirements §8. Per-package scripts: `dev`, `build`, `check` (tsc), `test`, `lint` — all must pass from each package.

## B.8 Testing strategy (mandated: happy path + ≥1 error case per story)

- **Vitest unit:** password hashing; JWT issue/verify; refresh rotation + all-active-family revoke on reuse; permission checks (every matrix cell, table-driven); MIME magic-byte verifier (accept real png/pdf + reject exe-renamed-.png); seq-dedupe merge; `clientMsgId` reconciliation (echo-before-ack replaces, never inserts); unread-count query (boundary/off-by-one at the cursor); direct `direct_key` canonicalization (A,B == B,A); email normalization.
- **supertest integration — happy paths:** register→login→refresh→logout lifecycle; admin invite→redeem→admin can act; direct create-or-reuse returns same id (incl. concurrent-create race → one row); group 3-member fan-out; broadcast admin post; seq-ordered pagination + `limit` cap; backfill `after_seq`; mark-read advances cursor; **late-joiner reads full pre-join history**; multipart message with attachment → download streams identical bytes.
- **supertest integration — mandated error paths (§5/§8, ≥1 per story):**
  - Auth: duplicate email → **409**; wrong password / unknown email → **401** (identical body); revoked-refresh reuse → **401 + whole family revoked**; auth rate-limit → **429**; protected route with no/expired token → **401, empty body**.
  - Direct/messages: non-member history fetch or post → **404** (no existence oracle); empty message (no body, no file) → **400**; attachment-only message (null body) → **accepted**.
  - Group/broadcast: non-owner rename/delete → **403**; member removing another → **403**; non-admin broadcast post → **403**; removed member's next request → **404** + no further WS events; broadcast membership add/remove post-creation takes effect immediately; owner-leave blocked / ownership transfer.
  - Attachments: non-member download → **404** (not 403); oversize → **413**; spoofed-MIME → **415** and **nothing persisted** (storage dir empty, no row); conversation delete → attachment rows gone **and** `storage.delete` invoked per key (blob removed).
  - Unread: mark-read with a **lower** seq than current → cursor unchanged (`GREATEST` non-regression); unread count exact across the cursor boundary.
- **Playwright E2E (key flows):** two-browser real-time DM delivery < 1s; **3+-member group live delivery**; reconnect→backfill→**no double-render** (incl. own-message echo/ack race); `4401` expiry-close → refresh-then-reconnect (not blind retry); WS backpressure terminate → reconnect → consistent state; unread badge updates without reload; golden-dazzle Send optimistic insert + failed-send retry.

## B.9 / B.10 Key decisions & risks (log)

- **Direct create-or-reuse:** enforced at the DB by a canonical `direct_key = 'min(uuidA,uuidB):max(uuidA,uuidB)'` column with a **partial unique index** (`WHERE direct_key IS NOT NULL`). Concurrent creates: one wins, the loser catches the unique-violation and re-selects — race-proof, no advisory locks, no check-then-insert gap.
- **No existence oracle:** every non-member request to `/conversations/:id/*` (and every non-member attachment fetch) returns a uniform **404**, never 403 — so membership can't be probed.
- **Attachments ride the multipart message-send** (canonical; no standalone upload endpoint): keeps `attachment.message_id NOT NULL`, zero orphan-staging lifecycle, one transaction, and no "attach someone else's uploaded file" class of bug. Trade-off (no pre-send upload-progress bar) is acceptable at the 20MB cap. *(A two-step upload was considered and rejected: it would require nullable `message_id`, an `uploader_id`, an ownership/one-time-use check, and a background sweep for unattached blobs — more surface, more risk. Only the ride-along model ships.)*
- **Attachment MIME allowlist (enumerated):** magic-byte-verifiable types only — `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `application/pdf`, and the zip-signed Office docs `application/vnd.openxmlformats-officedocument.{wordprocessingml.document, spreadsheetml.sheet, presentationml.presentation}` (docx/xlsx/pptx). **Excluded (needs owner sign-off):** `text/plain`, `text/csv`, legacy `.doc/.xls` — no reliable magic bytes, so §4.4's content-verification mandate can't be met; this narrows the requirement's "common docs" and is called out for sign-off. The allowlist is one array in the attachments service.
- **nginx same-origin proxy** in the composed stack fronts both `/api` and `/ws` → backend, so the `SameSite=Strict` refresh cookie stays first-party; dev keeps the Vite proxy for identical behavior.
- **Per-conversation seq lock (CRITICAL, §B.3):** the message-insert transaction takes `pg_advisory_xact_lock(hashtextextended(conversation_id::text, 0))` so committed-seq order matches visibility order within a conversation — closing the backfill message-loss race. Cost is negligible (locks are per-conversation, held only for the insert); it does **not** serialize the whole app, only concurrent sends to the *same* conversation.
- **Email is case-insensitive** (`lower(email)` unique index + service-side normalization) so `A@x.com`/`a@x.com` can't create duplicate accounts or ambiguous logins.
- **In-memory single-node WS hub + in-memory rate limiter** ⇒ single backend process only; acceptable for internal-pilot maturity. Do **not** run >1 replica without Redis pub/sub fan-out + a shared rate-limit store (deferred).
- **Global seq:** monotonic, not per-conversation gapless — ordering guaranteed, gaps acceptable; documented.
- **In-memory WS hub:** single-node only. Acceptable for internal pilot; horizontal scale (Redis pub/sub fan-out) is explicitly deferred (requirements are pilot-maturity, single deployable).
- **Local-disk storage** behind interface — S3 swap is one file.

---

# PART C — OPTIMIZATION PLAN (LOCKED)

Perceived speed is a **brand feature** (differentiation §6): target Telegram-grade instant feel. Budgets below are the acceptance bar.

## C.1 Frontend performance

- **Vite build:** route/feature code-splitting (lazy `import()` per feature); manual vendor chunk (react, tanstack-query, radix); tree-shake icons (per-icon imports). **Initial JS budget: < 200KB gzipped**; each lazy feature chunk < 60KB gz.
- **TanStack Query:** conversation list `staleTime: 60s`, `refetchOnWindowFocus: false`; message history as **infinite query**, `staleTime: Infinity` (messages are immutable in v1 → a fetched page can never go stale). **Cursor direction is explicit:** page 0 = newest; `getPreviousPageParam` returns the **oldest loaded `seq`** for older history; there is **no** `getNextPageParam` (newer messages arrive via WS patch into page 0). `maxPages` pinned to evict **oldest** pages only and never page 0 while it holds the live tail (naive `maxPages` evicts the end you're adding to — a real footgun with bidirectional data).
- **Optimistic send + WS-echo race (locked — closes the §4.5 double-insert):** the client generates a **`clientMsgId` (uuid)** per send, puts it in the optimistic row *and* in the multipart POST; the server **echoes `clientMsgId`** in both the REST ack and the `new-message` WS frame. **Reconciliation keys on `clientMsgId` first, real `id` second:** an incoming ack *or* echo matching a pending `clientMsgId` **replaces** that optimistic row in place — never inserts — so it's correct regardless of whether the echo beats the ack. Only after a row has a real `id` does the id-dedupe set apply. **Failed-send state:** on error/timeout mark the row `failed`, keep `clientMsgId` stable, offer inline retry; retry re-POSTs the same `clientMsgId` so a first attempt that actually landed still reconciles to one row. **WS events patch the cache** (`setQueryData`) — never `invalidateQueries` (which would refetch-storm on every message).
- **List virtualization:** `@tanstack/react-virtual` (variable size), `estimateSize` + `measureElement` for dynamic-height bubbles, overscan 6–8. Three locked behaviors, without which the thread jumps or yanks:
  - *Prepend anchoring:* before fetching an older page, capture `scrollHeight`; after it mounts+measures, set `scrollTop += (newScrollHeight − oldScrollHeight)` in a `useLayoutEffect` keyed on the **oldest loaded `seq`** — so the viewport stays pinned to what the user was reading.
  - *Auto-follow only when pinned:* track `isAtBottom` (~80px); on a new/optimistic message `scrollToIndex(last)` **only if** `isAtBottom`, else surface a **"N new ↓" gold pill** (reuses the gold-thread motif).
  - *Initial:* scroll to bottom after first measure (no visible jump); re-anchor to bottom on newest-row growth only while `isAtBottom`.
- **Attachments:** generate one **thumbnail at upload** (max 320px long edge, WebP q≈70, via `sharp`) for image types and render *that* in the list — a 20MB inline PNG is otherwise a multi-second scroll stall (this is **do-now**, not deferred — it's the only thing that actually fixes image-scroll cost + LCP). Store image `width`/`height` at upload and render `aspect-ratio` boxes so media loading causes **zero CLS**; `loading="lazy"` + `decoding="async"`. Because attachments are auth-gated streams (never public URLs), fetch with the JWT into a **blob URL cached in a small LRU** (revoke on eviction) so scrolling back doesn't re-download. Non-image attachments render a metadata card only — bytes fetched on click.
- **Fonts:** self-hosted `.woff2` Latin subsets. **Preload only Inter-440** (the body / LCP-critical face). Load **Fraunces with `font-display: optional`** (or `swap` **plus** explicit `size-adjust`/`ascent-override`/`descent-override` matched to the Georgia fallback) so a late serif swap causes **zero layout shift** — Fraunces is never on the LCP path, so it must not be preloaded. JetBrains Mono lazy.
- **Tailwind:** JIT content-scoped purge; no arbitrary-value sprawl.
- **Memoization hotspots:** `MessageRow` memoized on `(id, seq, body, readState)`; composer isolated so typing doesn't re-render the thread; selector-based subscriptions for unread counts.
- **Perceived-performance patterns:** optimistic insert (feels 0ms), warm-cache instant switch, skeletons only on true cold load, gold-dazzle button gives immediate tactile feedback.

## C.2 Backend performance

- **Indexes** (all in §B.3): `messages(conversation_id, seq)` powers history pagination, backfill, and unread counts; `conversation_members(user_id)` powers "my conversations"; `refresh_tokens(token_hash)` for O(1) refresh lookup.
- **Conversation-list query — one round-trip, no N+1** (serves preview + recency + unread, which the list *requires* per §A.5): for the current user's memberships, a **lateral** `SELECT body, seq, created_at, sender_id FROM messages WHERE conversation_id = m.conversation_id ORDER BY seq DESC LIMIT 1` (last-message preview + recency key) alongside a lateral `count(seq > last_read_seq)` (unread), `ORDER BY last_message.seq DESC NULLS LAST`. Both laterals are served by `messages(conversation_id, seq)` — no extra index, no per-row loop. (The earlier draft only computed unread and had no last-message/ordering source — the list literally couldn't render its preview or sort itself.)
- **WS/reconnect list handling:** WS `new-message` patches (a) the open conversation's history query *if cached*, and (b) **always** the `['conversations']` list cache (bump preview, resort by recency, increment unread for non-active conversations). On reconnect, after per-conversation backfill, **`invalidateQueries(['conversations'])`** — backfill only covers *open* conversations, so unread/preview for never-opened ones must be re-synced here.
- **Pooling:** pg pool (max 10 for pilot) via the Drizzle client; single pool reused; `statement_timeout` set so a missing index surfaces as an error, not a pile-up.
- **Attachment streaming:** the storage interface is **stream-shaped** (`put(key, Readable)` / `get(key): Readable`) — never buffer whole files in memory; upload size-gated before parse; download piped to response.
- **Payload/transport:** JSON body limit (~64KB — attachments go through the multipart route only); gzip/br compression on JSON responses but **excluded on `/attachments/:id`** (already-compressed bytes → wasted CPU, breaks `Content-Length`); HTTP keep-alive (`keepAliveTimeout` > any proxy idle timeout).

## C.3 WebSocket efficiency

- One connection per client, multiplexing all conversations. Heartbeat via **protocol `ping()`/`on('pong')` + `isAlive` sweep** every 30s (no JSON parse per heartbeat); sweep dead sockets. Membership-map lookup is O(members) per message; serialize the frame **once** (`JSON.stringify` outside the fan-out loop). For large broadcast member sets, fan out only to **connected** sockets (skip offline). Client reconnect uses **jittered exponential backoff** to avoid thundering-herd reconnect storms.
- **Backpressure (elegant, locked — with hysteresis):** check `ws.bufferedAmount` on each 30s heartbeat tick; **terminate the socket** only if it exceeds ~1MB on **two consecutive** checks (or ~4MB immediately) — rather than queue unboundedly in Node heap. This drops a truly-stuck consumer to the seq/backfill recovery path without thrashing a merely-slow client (a single-reading terminate would loop terminate→reconnect→backfill→re-buffer). The client reconnects and REST-backfills by `seq` — the exact recovery path the spec already mandates. The WebSocket is *allowed to be lossy*, so backpressure handling is simply "drop the stuck consumer."
- **Auth-expiry close code:** when a socket closes due to access-token expiry, use close code `4401` so the client knows to refresh-then-reconnect instead of blind backoff-retrying with a stale token (which would storm 401s).

## C.4 Real-time UX targets (acceptance budgets)

| Metric | Target (p95) | How measured |
|---|---|---|
| Send → own optimistic render | < 50ms | client timestamp diff |
| Send → recipient render (same LAN/pilot) | < 1s (requirement) | two-client Playwright timing |
| Reconnect → caught up | < 2s | backfill round-trip timing |
| Conversation switch (warm) | < 100ms | no network, cache read |

Instrumentation: server logs three `performance.now()` marks per message (`received → committed → fanout_done`) as one structured line (p95 from a log one-liner); client buffers `{message_id, e2e_ms}` and batch-POSTs to a `/api/v1/metrics` sink every 60s. No APM stack for the pilot.

## C.5 Web Vitals / Lighthouse targets

- **LCP < 2.0s**, **CLS < 0.05**, **INP < 200ms** on the conversation view. **Measurement (enforced in CI):** LCP/CLS/INP via **Lighthouse CI** on a scripted authenticated conversation-view load (cold cache); the < 200KB gz initial / < 60KB gz per-lazy-chunk budgets via **`size-limit`** failing the build.
- Top 5 chat-UI vitals killers to pre-empt: (1) unsized images → CLS (fixed-aspect placeholders); (2) full-history render → INP (virtualization); (3) layout thrash on new message → CLS (reserve composer/scroll anchor); (4) font FOUT/shift (preload Inter only + Fraunces `font-display:optional`/size-adjust); (5) refetch-on-socket-event jank (cache-patch instead).

## C.6 Do-now vs defer

| Do now (pilot-mandatory) | Defer (premature for pilot) |
|---|---|
| Hot-path indexes; single-query list (preview + recency + unread) | Redis pub/sub WS scaling |
| Optimistic sends (`clientMsgId`) + cache-patch from WS | CDN / object storage (S3) |
| Message-list virtualization **with scroll-anchoring** | Read receipts beyond `last_read_seq` |
| Streamed attachment up/download | Message search indexing |
| **Image thumbnails at upload (`sharp`)** | Service worker / offline cache |
| Code-splitting + `size-limit`/Lighthouse CI gates | Typing indicators, link unfurls (out of scope) |
| Font subset; preload Inter only; CLS placeholders | Per-family refresh-token revocation |

---

# PART D — DIFFERENTIATION (LOCKED, from competitor dossier)

Reference products (what users will compare Grove to) and the exact gaps Grove exploits — full dossier retained in project notes.

- **Slack** — adopt flat-row density + "New messages" divider; exploit its clutter/heaviness with a calm, focused portal.
- **Discord** — adopt category grouping + edge-pill unread + smooth backfill; exploit its gamer/dark aesthetic with premium warmth.
- **Teams** — adopt the *announcement-post look*; exploit its confusing hierarchy with a single clear one.
- **WhatsApp Web** — adopt the universal conversation-row anatomy + read-tick; exploit its phone-tether / personal baggage → "work-appropriate WhatsApp."
- **Telegram** — adopt perceived-speed / optimistic send; exploit its consumer/no-governance gap with organizational trust.
- **Google Chat** — the internal-comms incumbent an internal pilot is *actually* compared against at any Workspace shop. Material 3, white/grey, Google-blue on every affordance, Google Sans — indistinguishable from Gmail/Docs; a 2026 redesign cleaned the left rail (DMs / Spaces / Mentions distinct) with clearer unread dots. *Adopt:* keep DMs and channels as visually **distinct sidebar destinations**, not one mixed column. *Exploit:* total brand anonymity — it looks like every other Google surface; olive-and-cream is the literal anti-Google-Chat, "a room, not a utility."
- **Twist (Doist)** — the closest existing product to Grove's thesis, **and its cautionary tale.** Warm, rounded, un-urgent — the only competitor already aiming at "calm room"; channels→threads, an Inbox instead of aggressive badges, broadcast is just another thread. *Adopt:* the philosophy is Grove's own, and it's market proof calm is *wanted*. *Exploit / lesson:* Twist is widely felt to be **too** calm — async-only, no presence, feels *dead*, low adoption. The fix is the whole point of Part C: pair the calm aesthetic with Telegram-grade *live* responsiveness so Grove feels alive, not abandoned.

**Never break (muscle memory) — in scope:** Enter-to-send (Shift+Enter newline); Esc dismisses topmost layer without losing draft; bold unreads; ⌘/Ctrl+K quick switcher; hover message actions; recency-sorted list w/ preview; in-stream unread divider; consecutive grouping; drag-drop + paste attach; optimistic send with failed-retry state; `#` glyph for channels/broadcasts. **Added (genuine table stakes that were missing):**
- **Jump-to-latest + smart auto-scroll** *(critical, cheap):* stick to bottom only when already at bottom; otherwise a floating "N new ↓" gold pill. Without this, virtualization + live messages feels broken.
- **Scroll-anchor stability on backfill** *(critical):* prepending older pages must not move the viewport (the C.1 anchoring rule, promoted to a hard convention).
- **Per-conversation draft persistence** and **auto-focus composer on open** *(both cheap).*
- **Absolute timestamp on hover** over the relative inline time.

**Explicitly OUT of scope — do not fake** (per requirements §7 and the WS protocol §B.5): typing indicators (no typing event in the protocol), link/URL previews (no unfurl service; SSRF risk on an internal pilot), "seen by" read receipts beyond `last_read_seq`, and **functional `@`-mention autocomplete/notifications** — the requirements and schema define no mention feature, so v1 ships plain `@name` text styling only. Omitting a convention cleanly beats half-building it.

**Distinctions — pressure-tested (honest tiers, not a flat list):**

*Tier 1 — genuine moat (these three reinforce each other; no competent team ships them by default):*
1. **Gold-as-action scarcity: cream canvas · olive chrome · gold only on action + unread** *(cheap).* The *discipline* is the differentiator, not the hue — at rest, gold appears on at most one element per viewport region (the composer CTA, the unread thread), never on secondary-hover or icons except the broadcast megaphone seal. Enforce with a design-review checklist + a Tailwind lint guard (`gold-*` disallowed outside `btn-gold`/`unread-*`/`.broadcast-seal`). Folds in the **olive-tint avatar mosaic**: hash user-id → hue clamped to the olive band (H 60–90°, S 15–25%, L 35–55%), cream initials — the roster reads as one grove, never a rainbow. None of the seven reference products can copy this without abandoning their own brand color.
2. **Broadcasts as letterhead announcements** *(medium)* — the requirement's headline feature made *visible*. Full-width `cream-100`, 2px `olive-600` top rule, 28px `gold-500` wax-seal megaphone, Fraunces `title`, sender name+role in `meta`, `cream-300` hairline footer with delivery meta ("Delivered quietly to 24 people · 9:41"). One-time fade + 8px rise over 260ms `emphasized` — a slower, more ceremonial entrance than a normal message (reduced-motion → static). Teams/Google Chat/Twist all *have* announcement posts but style them as slightly-bigger chat messages; the letterhead card is the claim none of them make.
3. **Unified "gold thread" unread system** *(cheap–medium).* One motif, four surfaces, one token: sidebar 3px `gold-600` left bar + bold name; `gold-600` count pill; in-stream "New messages" hairline with a centered gold-stitch node + Fraunces-italic "New"; favicon gold-dot + "(N) Grove" tab title. Marking read retracts all four in one animation frame. The *unification* is the distinction — everyone has unread cues, none tell one coherent story.

*Tier 2 — rare and reinforcing (keep, but a polished team could match):*
4. **Editorial Fraunces serif** for titles / channel headers / broadcast headings / empty states *(cheap)* — genuinely unused in chat, does the "private members' club" heavy lifting, but one font swap from being copied, so it supports the moat rather than being it.
5. **Calm-by-default notifications + warm microcopy** *(cheap)* — gold not red, "You're all caught up." The copy is imitable; the durable part is the enforced *restraint policy* (no red, no count-inflation, no aggressive toasts).

*Tier 3 — sensible default, NOT a differentiator (ship it because it's right, don't sell it):*
6. **Hybrid layout**: flat rows in channels, soft bubbles in DMs. iMessage/WhatsApp/Slack already establish both idioms — combining them differentiates nothing.

*Cut:* **"perceived speed as a distinction"** — demoted to a **quality bar** (every reference product is already fast; "fast" wins no comparison). Its real role: the *antidote to Twist's failure mode* — a calm tool reads as dead unless it feels instantly alive. Every optimistic-send/warm-cache/<1s budget in Part C stays; it's just framed as "what makes the calm positioning survivable," not marketed. **"Quiet-hours cream dimming"** — cut: dimming pushes the canvas to `cream-200` and gold to `gold-600`, which *regresses the WCAG ratios Part A v1.1 was retuned to hit* (the unread pill at 3.40:1 has no headroom). Not worth the a11y risk for the pilot.

**Positioning:** *Grove is the calm, premium company channel. Every reflex from Slack, Teams, WhatsApp, and Google Chat still works — so it needs zero training — but the clutter, the labyrinth, and the personal-phone baggage are gone. Everyday chat feels effortless; official word arrives like a letter, not a ping. It carries Telegram's speed and a private club's polish at exactly an internal pilot's scope: fast 1:1s and groups, admin broadcasts that read as announcements, secure attachments, and one unread thread you can trust at a glance. Where Twist went calm and felt dead, Grove stays calm and feels alive.*

---

# PART E — BUILD ORDER (locked to requirements M1–M5)

| Milestone | Scope | Design/Perf gates added by this plan |
|---|---|---|
| **M1 Foundation** | monorepo, Docker Compose, auth (register/login/refresh/logout/revocation, seeded admin), migrated schema | design tokens + Tailwind config in place; `.env.example`; tsc strict + lint green |
| **M2 Direct msg** | 1:1 create-or-reuse, send/receive REST (**`POST …/messages` ships as multipart from M2** — text-only, files-optional — so M5 adds MIME sniffing/thumbnails without changing the endpoint's content type mid-build), seq-paginated history | conversation-row + DM bubble components; optimistic send w/ `clientMsgId`; infinite query |
| **M3 Real-time** | ws layer, live DM delivery, seq reconnect/backfill + dedupe | <1s delivery + reconnect budgets tested; gold-thread unread wiring |
| **M4 Groups & broadcast** | group create/membership/permissions, admin broadcast + read-only enforcement | flat-row channel layout; **letterhead broadcast card**; permission matrix tests |
| **M5 Attachments, unread & polish** | upload behind storage iface, magic-byte MIME, unread cursors/counts, tests, docs | virtualization, thumbnails/placeholders, full a11y pass, Lighthouse targets, README |

**Definition of Done per milestone (locked, = requirements §8):** tsc strict + lint pass · Vitest + supertest green (happy + ≥1 error each) · `docker compose up` runs it end-to-end · short demo of acceptance criteria · README updated.
