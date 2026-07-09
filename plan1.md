# WhatsApp SaaS Bot — Upgrade Plan

**Status**: planning — no code written yet  
**Last updated**: 2026-07-07 (rev 5 — TDD added for business logic layer, Vitest, Wrangler CLI for deployment)  
**Server**: Azure Mumbai · 1GB RAM · 2vCPU · 2GB swap · 30GB SSD  
**Target scale**: ≤15 WhatsApp accounts (one VPS worker, no horizontal scaling needed yet)

---

## 1. What the current code does (honest baseline)

| File | Does |ft backoff
- Media preloaded into RAM (avoids repeated disk reads)
- 14-day cooldown window prevents spam

**What it is NOT yet:**
- Not multi-tenant (config is static `.env`, one set of media for all accounts)
- No database (state lives in one JSON file)
- No frontend (QR is printed to terminal)
- No auto-reply differentiation (same reply to every message, no keyword logic)
- No follow-up system
- No bulk messaging
- No API layer
- No auth

---

## 2. What we're building

A **multi-tenant WhatsApp automation SaaS** where:

- Each **client** (business) has a login and manages their own WhatsApp account(s)
- Each account can independently enable/configure three features:
  1. **Auto-reply** — fixed reply on first contact + optional keyword-triggered replies
  2. **Follow-up** — single message after configurable days of silence
  3. **Bulk messaging** — continuous human-paced drip to a contact list
- **Frontend**: Astro static site on Cloudflare Pages (free), with Preact islands for interactivity + tailwind agent skills npx skills add Lombiq/Tailwind-Agent-Skills
- **Backend**: one Node.js process on the VPS — Express API + Baileys socket manager + scheduler engine
- **Database**: SQLite (WAL mode) via Drizzle ORM — stays on VPS, zero hosting cost
- **Media**: Cloudinary free tier (25GB) — images/audio/video for replies
- **Auth**: JWT rolled by us (short-lived access token + refresh token stored in DB)

---

## 3. Architecture

```
┌─────────────────────────────────────────────────────┐
│  FRONTEND — Astro + Preact islands                   │
│  → Deployed: Cloudflare Pages (free)                 │
│  → Calls backend API over HTTPS with JWT             │
└──────────────────────┬──────────────────────────────┘
                       │ HTTPS + Bearer JWT
┌──────────────────────▼──────────────────────────────┐
│  VPS: single Node.js process (PM2)                   │
│                                                      │
│  ┌─────────────────┐  ┌──────────────────────────┐  │
│  │  Express API    │  │  Baileys Socket Manager  │  │
│  │  /api/*         │  │  accountId → WASocket    │  │
│  │  JWT auth       │  │  QR/pairing streams      │  │
│  └────────┬────────┘  └────────────┬─────────────┘  │
│           │                        │                  │
│  ┌────────▼────────────────────────▼─────────────┐  │
│  │  Scheduler Engine (setInterval loops)          │  │
│  │  - Sender loop: every 5s → drains outbound_queue│ │
│  │  - Follow-up: every hour → checks 14-day silence│ │
│  │  - Bulk drip: every 2min → picks N pending rows │  │
│  └────────────────────────┬───────────────────────┘  │
│                           │                           │
│  ┌────────────────────────▼───────────────────────┐  │
│  │  SQLite (WAL) via Drizzle ORM                  │  │
│  │  File: /home/prisonbreak/whatsapp-bot/data/db   │  │
│  └────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────┘
                       │ media upload/URL
┌──────────────────────▼──────────────────────────────┐
│  Cloudinary (free tier, 25GB)                        │
│  Client uploads media → Cloudinary URL stored in DB  │
└─────────────────────────────────────────────────────┘
```

**Why one process:** 15 Baileys sockets ≈ 450–600MB RAM. One Node.js process handles async I/O for all of them without any IPC overhead. Add a second worker only when accounts exceed ~20.

**Why SQLite not Postgres:** Single writer, no network, trivial at this scale. WAL mode gives concurrent reads + one writer — enough for 15 accounts. Upgrade trigger: a second server.

---

## 4. Tech stack decisions (with reasoning)

| Layer | Choice | Why |
|---|---|---|
| Runtime | Node.js (existing) | Baileys is Node-only; keep existing TS setup |
| Language | TypeScript (existing) | Already set up; strict mode on |
| HTTP | **Fastify v5** | 2.3× faster than Express v5 under real workload (auth + DB), lower GC pressure, native Pino integration (no separate logger setup), plugin-based encapsulation, actively maintained (435 contributors vs Express's 1 commit/30 days). Async errors handled natively. |
| ORM | **Drizzle ORM** + better-sqlite3 | Type-safe, minimal overhead, drizzle-sqlite skill covers all SQLite traps |
| DB | **SQLite WAL** | Single-file, zero hosting cost, adequate for 15 tenants |
| Validation | **Zod** (+ drizzle-zod) | Schema-derived validators, no duplication |
| Auth/JWT | **jose** | Replaces jsonwebtoken (unmaintained since 2022). Same complexity, IETF standards-compliant, actively maintained. |
| Passwords | **argon2** | PHC 2015 winner, memory-hard, native Node bindings, faster and safer than bcrypt |
| Media | **Cloudinary** SDK | Free 25GB, handles image/video/audio, CDN delivery |
| Frontend | **Astro v5** (static) + **Preact** islands | Zero JS by default, islands for interactive parts only |
| CSS | **Tailwind v4** | 5x faster builds than v3, CSS-first config (`@theme {}`), design tokens as CSS custom properties |
| Frontend host | **Cloudflare Pages** (free) | Generous limits, good CDN, pairs naturally with Astro static export |
| Process mgr | **PM2** (existing) | Keep it; just update max_memory to 700M |
| WA transport | **Baileys v7-rc13** (existing) | Already stable on server, keep version |
| Real-time | **SSE** (Server-Sent Events) for QR stream | Simpler than WebSocket for one-directional push; no library needed |
| File parsing | **xlsx** | Handles both CSV and Excel (.xlsx/.xls) in one package. You said "csv/excel" — this covers both. Replaces the separate csv-parse dependency. |
| Testing | **Vitest** | TypeScript-native, 10× faster than Jest, Jest-compatible API. Used for unit tests (business logic) and integration tests (Fastify `app.inject()`). |
| Frontend deploy | **Wrangler CLI** | `wrangler pages deploy` — deploys Cloudflare Pages from terminal. `wrangler pages secret put` — sets env vars without touching the dashboard. |
| API tunnel | **cloudflared** | Cloudflare Tunnel daemon — separate from Wrangler. Exposes VPS port 3001 to a public HTTPS URL with zero firewall changes. |

**Note on CommonJS vs ESM**: The current project is `"type": "commonjs"`. Baileys v7 works with CommonJS here (proven by running server). Do NOT migrate to ESM unless Baileys forces it — that risks breaking a live system.

---

## 5. Database schema (Drizzle / SQLite)

```typescript
// All tables use integer PK with autoincrement
// WAL mode + foreign_keys ON + busy_timeout 5000 set on connection init

clients               // one row per SaaS client (business owner)
  id, email, password_hash, refresh_token, created_at

accounts              // one WhatsApp number per row
  id, client_id→clients, phone_label, status, session_path, created_at
  -- status: 'pending' | 'connected' | 'disconnected' | 'banned'
  -- session_path: relative path like 'auth/account-123' (Baileys multi-file state)
  -- index on client_id

account_features      // feature toggle + config per account
  account_id→accounts, feature_key, enabled, config_json
  -- feature_key: 'auto_reply' | 'keyword_reply' | 'follow_up' | 'bulk_message'
  -- primary key: (account_id, feature_key)
  -- config_json shapes:
  --   follow_up:    { delay_days: 14 }
  --   bulk_message: { daily_limit: 50 }   ← client-controlled per-day cap

fixed_reply_config    // what to send as first-ever reply
  account_id→accounts [PK], reply_text, media_url, media_type, updated_at
  -- one row per account; upsert to update

keyword_rules         // triggered on messages AFTER fixed reply was sent
  id, account_id→accounts, trigger_keyword, match_type, reply_text, media_url, media_type
  -- match_type: 'exact' | 'contains'
  -- index on account_id

follow_up_config      // the follow-up message config
  account_id→accounts [PK], message_text, media_url, media_type, delay_days, updated_at

conversations         // one row per (account, contact) pair
  account_id→accounts, jid, fixed_reply_sent, followup_sent, last_inbound_at, last_outbound_at
  -- primary key: (account_id, jid)
  -- fixed_reply_sent: boolean — gates the two-tier auto-reply logic
  -- followup_sent: boolean — reset to false when contact messages again
  -- index on (account_id, last_inbound_at) for follow-up scheduler query

bulk_contacts         // the contact list for bulk drip per account
  id, account_id→accounts, phone_number, name, added_at, status
  -- status: 'pending' | 'sent' | 'failed'
  -- unique (account_id, phone_number) — prevent duplicates
  -- index on (account_id, status) for drip scheduler query

outbound_queue        // unified send queue for all three features
  id, account_id→accounts, jid, source_feature, payload_json, priority, scheduled_at, status, retry_count, created_at
  -- source_feature: 'auto_reply' | 'keyword_reply' | 'follow_up' | 'bulk'
  -- priority: 1=auto_reply, 2=keyword_reply, 3=follow_up, 4=bulk
  -- status: 'pending' | 'sending' | 'sent' | 'failed'
  -- index on (status, scheduled_at) for sender loop

message_log           // audit trail — kept for debugging/stats
  id, account_id→accounts, jid, direction, content_type, content_ref, timestamp
  -- direction: 'inbound' | 'outbound'
  -- content_ref: text content or Cloudinary URL
  -- index on (account_id, timestamp)
```

**Total tables: 10.** Every table maps to an explicit feature. No speculative columns.

---

## 6. Feature logic (exact behaviour)

### 6.1 Auto-Reply (two-tier)

Triggered: every inbound private message (not groups, not fromMe)

```
inbound message from jid on account X
│
├─ lookup conversations(account_id=X, jid)
│
├─ fixed_reply_sent = false?
│   YES → enqueue fixed_reply_config for X
│          set fixed_reply_sent = true
│          STOP (do not check keywords on this message)
│
└─ fixed_reply_sent = true AND keyword_reply feature enabled?
    YES → match message text against keyword_rules for X
           match found → enqueue that keyword's reply
           no match    → do nothing (silent, as requested)
    NO  → do nothing
```

`payload_json` in outbound_queue stores: `{ type: 'text'|'image'|'audio'|'video'|'location', text?, url?, lat?, lng? }`

### 6.2 Follow-Up

Runs: every hour via `setInterval`

```
SELECT conversations WHERE:
  account has follow_up feature enabled
  AND last_inbound_at < now() - delay_days
  AND followup_sent = false
  AND account status = 'connected'

→ for each row: enqueue follow_up_config message
→ mark followup_sent = true

On any inbound message: reset followup_sent = false (handled in inbound handler)
```

### 6.3 Bulk Messaging (continuous drip with daily cap)

Runs: every 2 minutes via `setInterval`

Client sets their own daily limit (e.g. 20, 50, 100) from the frontend. Default: 30.

```
Per account with bulk_message feature enabled AND status='connected':

  1. Read daily_limit from account_features.config_json for this account

  2. Count how many were sent today:
     SELECT COUNT(*) FROM outbound_queue
     WHERE account_id=X AND source_feature='bulk'
     AND DATE(created_at, 'localtime') = DATE('now', 'localtime')
     AND status IN ('sending', 'sent')
     → sent_today

  3. remaining = daily_limit - sent_today
     IF remaining <= 0: skip this account (daily cap reached)

  4. batch = MIN(3, remaining)   ← never enqueue more than 3 per tick
     SELECT bulk_contacts WHERE account_id=X AND status='pending'
     ORDER BY RANDOM() LIMIT batch
     ↑ RANDOM() is critical — if contacts were uploaded in sorted/grouped batches
       (e.g. sequential CSV), sending in that order is a detectable pattern.
       Random selection + random send delay = looks like organic human activity.

  5. Enqueue each, mark bulk_contacts.status = 'sending'
     (updated to 'sent'/'failed' by sender loop after actual send)
```

3 per 2-minute tick = ~90/hour max. With a 50/day cap, the system stops mid-day once the cap is hit — no config reset needed, the COUNT query does it naturally. Midnight resets automatically because DATE('now') changes.

### 6.4 Sender Loop

Runs: every 5 seconds via `setInterval`

```
SELECT outbound_queue WHERE status='pending' AND scheduled_at <= now()
ORDER BY priority ASC, scheduled_at ASC
LIMIT 5 per connected account

For each row:
  1. Mark status='sending'
  2. Random jitter delay: 3–12 seconds
  3. Send via Baileys sock.sendMessage()
  4. On success: status='sent', update message_log
  5. On failure: retry_count++
                 if retry_count < 3: status='pending', scheduled_at += backoff
                 else: status='failed'
```

Jitter is critical: WhatsApp's anti-spam detects robotic uniform intervals.

---

## 7. API routes

All routes under `/api`. Protected by `authenticate` middleware (verifies JWT) except auth routes.

```
POST   /api/auth/login                     — email+password → access+refresh tokens
POST   /api/auth/refresh                   — refresh token → new access token
GET    /api/auth/me                        — current client info

GET    /api/accounts                       — list client's accounts
POST   /api/accounts                       — add account (creates DB row, starts Baileys socket)
DELETE /api/accounts/:id                   — disconnect + remove (keep logs)
GET    /api/accounts/:id/status            — { status, phone_label }

GET    /api/accounts/:id/qr                — SSE stream: emits {type:'qr', data: qrString} until connected
POST   /api/accounts/:id/pair              — body: {phone} → triggers Baileys pairing code → emits code via same SSE or response

GET    /api/accounts/:id/features          — all feature toggles + config
PUT    /api/accounts/:id/features/:key     — toggle enabled, update config_json

GET    /api/accounts/:id/auto-reply/fixed
PUT    /api/accounts/:id/auto-reply/fixed  — update fixed reply (text + media_url)

GET    /api/accounts/:id/keywords
POST   /api/accounts/:id/keywords
PUT    /api/accounts/:id/keywords/:kid
DELETE /api/accounts/:id/keywords/:kid

GET    /api/accounts/:id/follow-up
PUT    /api/accounts/:id/follow-up

GET    /api/accounts/:id/contacts          — paginated (cursor-based)
POST   /api/accounts/:id/contacts          — add single contact
POST   /api/accounts/:id/contacts/import   — multipart CSV → bulk insert
DELETE /api/accounts/:id/contacts/:cid

POST   /api/media/upload                   — multipart → Cloudinary → { url, type }

GET    /api/accounts/:id/bulk/stats         — { sent_today, daily_limit, pending_count, total_sent }
GET    /api/accounts/:id/stats             — message counts, queue depth, recent logs
```

**Validation**: Every route handler uses a Zod schema (derived from Drizzle insert schemas via `createInsertSchema` where applicable).

---

## 8. Baileys socket manager

```typescript
// src/baileys/manager.ts

// In-memory map: accountId (number) → { sock: WASocket, qrListeners: SSE res[] }
const sockets = new Map<number, SocketEntry>();

export async function startAccount(accountId: number): Promise<void>
export async function stopAccount(accountId: number): Promise<void>
export function getSocket(accountId: number): WASocket | undefined
export function addQRListener(accountId: number, res: Response): void  // SSE
export async function requestPairingCode(accountId: number, phone: string): Promise<string>
```

On startup (`src/index.ts`): query all accounts with `status='connected'` and call `startAccount` for each. This restores sessions from their `session_path` auth folders — no re-scanning needed.

**QR / Pairing flow:**
1. Client clicks "Add Account" → frontend opens SSE connection to `/api/accounts/:id/qr`
2. Server creates account row (status='pending'), calls `startAccount`
3. Baileys emits QR → server forwards to SSE stream as `data: {"type":"qr","data":"..."}\n\n`
4. Client can also enter their phone number → POST `/api/accounts/:id/pair` → Baileys `requestPairingCode` → server sends `data: {"type":"code","data":"12345678"}\n\n`
5. On `connection='open'`: update account status to 'connected', close SSE stream

---

## 9. Frontend pages (Astro + Preact)

```
frontend/src/pages/
├── index.astro                  — login form (Preact island: handles form submit + JWT storage)
├── dashboard/
│   ├── index.astro              — overview: accounts list, quick stats per account
│   ├── accounts.astro           — add/remove accounts, QR modal + pairing modal (Preact)
│   ├── auto-reply/
│   │   ├── [accountId].astro    — fixed reply config + keyword rules table (Preact)
│   ├── follow-up/
│   │   ├── [accountId].astro    — follow-up message + delay config (Preact)
│   ├── bulk/
│   │   ├── [accountId].astro    — contact table + CSV upload + toggle (Preact)
│   └── settings.astro           — feature toggle switches per account (Preact)
```

**Auth storage**: `localStorage` for access token, httpOnly cookie NOT possible (static site), so JWT in `localStorage` with short expiry (15min) + silent refresh on every API call. Fine at this scale.

**API client** (`src/lib/api.ts`): thin fetch wrapper that injects `Authorization: Bearer` header and handles 401 → refresh → retry automatically.

---

## 10. Directory structure (final)

```
whatsapp-bot/                    ← VPS + local repo
├── src/
│   ├── index.ts                 — startup: DB migrate, start Express, start Baileys, start schedulers
│   ├── api/
│   │   ├── app.ts               — Express app (CORS, helmet, JSON, routes, error handler)
│   │   ├── routes/
│   │   │   ├── auth.ts
│   │   │   ├── accounts.ts
│   │   │   ├── features.ts
│   │   │   ├── auto-reply.ts
│   │   │   ├── follow-up.ts
│   │   │   ├── contacts.ts
│   │   │   └── media.ts
│   │   └── hooks/
│   │       └── authenticate.ts     — Fastify onRequest hook (replaces Express middleware)
│   ├── baileys/
│   │   ├── manager.ts           — socket lifecycle + QR/pairing SSE
│   │   └── inbound.ts           — handles messages.upsert, queues replies
│   ├── engine/
│   │   ├── sender-loop.ts       — drains outbound_queue every 5s
│   │   ├── follow-up.ts         — hourly scheduler
│   │   └── bulk-drip.ts         — 2-min scheduler
│   ├── db/
│   │   ├── client.ts            — Drizzle singleton (WAL + FK + busy_timeout)
│   │   ├── schema.ts            — all 10 tables
│   │   └── migrations/          — drizzle-kit generated SQL
│   ├── storage/
│   │   └── cloudinary.ts        — upload helper, returns { url, type }
│   ├── auth/
│   │   └── jwt.ts               — sign/verify access + refresh tokens
│   └── logger.ts                — pino (keep existing)
├── frontend/                    ← Astro project (separate repo or subfolder)
│   ├── src/
│   │   ├── pages/
│   │   ├── components/          — Preact islands
│   │   └── lib/                 — api.ts, auth.ts
│   └── astro.config.mjs
├── data/
│   └── bot.db                   — SQLite database file
├── auth/                        — Baileys session folders (one per account)
│   └── account-<id>/
├── drizzle.config.ts
├── ecosystem.config.js          — update max_memory to 700M
├── package.json
├── tsconfig.json
└── .env
```

---

## 11. Build phases

Each phase ends with a working, deployable state.

### Phase 1 — Foundation (2–3 days)
- [ ] Add dependencies: `better-sqlite3`, `drizzle-orm`, `drizzle-kit`, `express`, `helmet`, `cors`, `zod`, `drizzle-zod`, `jsonwebtoken`, `multer`, `cloudinary`
- [ ] Write `src/db/schema.ts` with all 10 tables
- [ ] Configure `drizzle.config.ts`, run first migration
- [ ] Write `src/db/client.ts` singleton (WAL + FK + busy_timeout pragmas)
- [ ] Write `src/auth/jwt.ts`
- [ ] Write `src/api/app.ts` skeleton (Fastify instance + all plugins registered) + auth routes
- [ ] Wire `src/index.ts` to start Fastify (Baileys startup preserved, not touched)
- **Verify**: `POST /api/auth/login` returns a valid JWT

### Phase 2 — Account management + QR (3–4 days)
- [ ] Write `src/baileys/manager.ts` (replaces direct call in current `index.ts`)
- [ ] Write `src/api/routes/accounts.ts` with SSE QR stream and pairing code
- [ ] On startup: restore all `status='connected'` accounts
- [ ] Update `ecosystem.config.js` max_memory to 700M
- **Verify**: Add account via API → QR appears in browser → scan → status updates to 'connected'

### Phase 3 — Auto-Reply (3–4 days)
- [ ] Write `src/baileys/inbound.ts` (moves logic from current `bot.ts`)
- [ ] Write `src/engine/sender-loop.ts`
- [ ] Write `src/api/routes/auto-reply.ts`, `src/api/routes/features.ts`
- [ ] Write `src/storage/cloudinary.ts`, `src/api/routes/media.ts`
- [ ] Frontend: login page, accounts page, auto-reply config page
- **Verify**: Incoming message → correct two-tier reply sent with right media

### Phase 4 — Follow-up + Bulk (3–4 days)
- [ ] Write `src/engine/follow-up.ts`
- [ ] Write `src/engine/bulk-drip.ts`
- [ ] Write `src/api/routes/contacts.ts` (single + CSV import)
- [ ] Write `src/api/routes/follow-up.ts`
- [ ] Frontend: follow-up page, bulk/contacts page
- **Verify**: Contact with 14+ day silence gets follow-up; bulk contacts drip at human pace

### Phase 5 — Polish + Deploy (2–3 days)
- [ ] Dashboard overview with stats (queue depth, message counts)
- [ ] Feature toggle switches
- [ ] Astro build + Cloudflare Pages deploy
- [ ] `.env` updated with Cloudinary keys
- [ ] Full smoke test: register client, add account, configure all 3 features, verify sends
- **Verify**: Full end-to-end flow from new client signup to receiving a bulk message

---

## 12. Resource budget (VPS)

| Component | RAM estimate |
|---|---|
| Node.js base process | ~50MB |
| Express + Drizzle + schedulers | ~10MB |
| Baileys × 15 accounts | ~450–600MB |
| pino logger overhead | ~5MB |
| **Total** | **~515–665MB** |

Stays within 1GB. Swap acts as buffer. PM2 `max_memory_restart` → set to `700M`.  
SQLite DB size at 15 clients, thousands of contacts: < 50MB easily.  
Cloudinary uploads: free tier 25GB, media never touches VPS disk.

---

## 13. Non-goals (not in this version)

| Feature | Add trigger |
|---|---|
| Postgres / Supabase DB | Second server needed |
| Redis / message broker | > 20 accounts on one box |
| Multi-worker sharding | > 20 accounts |
| Billing / Stripe | Paying clients ready to onboard |
| Admin panel (operator view) | When first client needs support |
| Docker / container deploy | When moving to managed infra |
| API versioning | When breaking changes are needed |
| WhatsApp Cloud API (Meta) | If Baileys gets banned for many accounts |

---

## 14. Open risks to watch

1. **Baileys v7-rc13 is RC**: monitor `@whiskeysockets/baileys` releases. Do not auto-update on the live server without testing locally first.
2. **WhatsApp bans**: bulk + follow-up use jitter and low batch sizes to mitigate. Still a real risk. Advise clients not to send spammy content.
3. **Single-writer SQLite**: the sender loop, follow-up scheduler, bulk drip, and API all write. They run in one Node.js event loop (no parallel threads), so there is no actual write contention — but `busy_timeout=5000` and serialized writes are still set as belt-and-suspenders.
4. **Session persistence**: Baileys auth state is on the VPS disk. If the disk dies, all accounts need re-scanning. Periodic backup of `auth/` folder is advisable (cron job, not in scope of this plan).
5. **CommonJS constraint**: do not add ESM-only packages without testing compatibility with the existing TypeScript + CommonJS setup.

---

## 15. Confirmed decisions (2026-07-07)

1. **Separate deploy**: the current running server is left untouched. New system is built locally, then deployed as the replacement when all blocks are verified.
2. **Existing session import**: the `auth/bot2/` Baileys session on the server will be imported. Seed script inserts a row into `accounts` with `session_path = 'auth/bot2'` and `status = 'connected'` — no re-scanning needed.
3. **Bulk daily limit**: client-controlled per-account daily cap. Tracked by querying `outbound_queue` (COUNT WHERE DATE = today). Midnight resets automatically — no cron, no counter column.
4. **Local development**: backend runs via `tsx watch src/index.ts` on port 3001. Astro dev server on port 4321. Two terminals.
5. **Monorepo**: one git repo. Backend at root. Frontend at `frontend/` subfolder with its own `package.json`.

---

## 16. Frontend design system (Framer → Tailwind)

Design reference: `DESIGN.md` in project root (generated via `npx getdesign@latest add framer`).

The UI uses the Framer design aesthetic: pure black canvas, white display type, single blue accent (`#0099ff`), gradient spotlight cards as feature tiles. No light mode.

### Tailwind v4 config (CSS-first — no JS config file)

Tailwind v4 replaces `tailwind.config.js` with an `@theme {}` block directly in your CSS. This is cleaner and maps perfectly to design token files like `DESIGN.md`.

```css
/* frontend/src/styles/global.css */
@import "tailwindcss";

@theme {
  /* Colors */
  --color-canvas:        #090909;
  --color-s1:            #141414;
  --color-s2:            #1c1c1c;
  --color-hairline:      #262626;
  --color-hairline-soft: #1a1a1a;
  --color-ink:           #ffffff;
  --color-ink-muted:     #999999;
  --color-accent:        #0099ff;
  --color-grad-violet:   #6a4cf5;
  --color-grad-magenta:  #d44df0;
  --color-grad-orange:   #ff7a3d;
  --color-success:       #22c55e;
  --color-danger:        #ef4444;

  /* Fonts */
  --font-display: "Mona Sans", "Inter", sans-serif;
  --font-body:    "Inter Variable", "Inter", sans-serif;

  /* Letter spacing */
  --tracking-display: -0.05em;
  --tracking-tight:   -0.03em;
  --tracking-snug:    -0.01em;

  /* Border radius */
  --radius-xs:   4px;
  --radius-sm:   6px;
  --radius-md:   10px;
  --radius-lg:   15px;
  --radius-xl:   20px;
  --radius-2xl:  30px;
  --radius-pill: 100px;
}
```

This file is imported in `Base.astro`. All the tokens are then available as Tailwind utilities: `bg-canvas`, `text-ink-muted`, `rounded-pill`, `tracking-display`, `font-display`, etc.

**`astro.config.mjs`** — Tailwind v4 with Astro uses `@astrojs/tailwind` v6+ or the new `@tailwindcss/vite` plugin directly:

```js
import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import tailwindcss from '@tailwindcss/vite';  // Tailwind v4's official Vite plugin

export default defineConfig({
  output: 'static',
  integrations: [preact()],
  vite: { plugins: [tailwindcss()] },
});
```

**Font note**: GT Walsheim Medium (Framer's actual display font) is not freely available. Use **Mona Sans** (GitHub open-source, geometric, close visual match). Self-host in `public/fonts/`. Inter Variable for body text via Google Fonts or self-hosted.

### Reusable class patterns (apply these consistently)

```
btn-primary   bg-ink text-canvas text-sm font-medium rounded-pill px-[15px] py-[10px]
              hover:bg-ink/90 active:scale-95 transition-all
btn-secondary bg-s1 text-ink text-sm font-medium rounded-pill px-[15px] py-[10px]
              hover:bg-s2
input-field   bg-s1 text-ink text-sm rounded-md px-[14px] py-[10px]
              border border-hairline
              focus:outline-none focus:ring-1 focus:ring-accent/30
card          bg-s1 rounded-xl p-xl border border-hairline-soft
card-featured bg-s2 rounded-xl p-xl border border-hairline
spotlight     rounded-2xl p-8 text-ink   (+ bg-grad-violet / bg-grad-magenta / bg-grad-orange)
badge-on      bg-success/10 text-success text-xs font-medium rounded-xs px-2 py-0.5
badge-off     bg-s1 text-ink-muted text-xs font-medium rounded-xs px-2 py-0.5
badge-pending bg-grad-orange/10 text-grad-orange text-xs font-medium rounded-xs px-2 py-0.5
```

---

## 17. Frontend pages — layout breakdown

### 17.1  `/` — Login

Full-viewport black canvas, centered column (max-w-sm).

```
[App name — display font, display-md size, tracking-display, ink]
[Tagline — "WhatsApp automation." — body-lg, ink-muted]
[gap]
[email input]
[password input]
[btn-primary "Sign In" — full width, spinner during request]
[inline error — text-danger, aria-live="polite"]
```

Decorative: one `spotlight` grad-violet card blurred behind the form at -z-10 (CSS only, no JS).

### 17.2  `/dashboard` — Overview

Dashboard shell: sticky top nav (56px) + fixed left sidebar (240px) + content area.

**Top nav**: wordmark left · account selector pill center · logout icon button right.

**Sidebar links**: Overview · Accounts · Auto-Reply · Follow-Up · Bulk · Settings.
Active = 2px left accent bar + text-ink. Inactive = text-ink-muted. Mobile: hamburger.

**Content — stat cards (3-up grid)**:
```
[Messages sent today]  [Bulk sent today / limit]  [Follow-ups sent]
  card                   card — progress bar          card
```

**Content — feature spotlight cards (3-up grid)**:
```
[spotlight-violet  Auto-Reply]   [spotlight-magenta  Follow-Up]   [spotlight-orange  Bulk]
  ON/OFF badge                     ON/OFF badge                     ON/OFF badge + progress
  "3 keywords configured"          "14 days · 5 eligible"           "47 pending"
  → link to config page            → link to config page            → link to config page
```

### 17.3  `/dashboard/accounts` — Accounts

```
[Page title]  [btn-primary "Add Account" — opens AccountModal]

[Account list]
  Each account: card
    phone_label (editable inline)  |  status badge  |  [Disconnect] [Delete]
```

**AccountModal (Preact)**:
```
Step 1: Label input → Continue
Step 2: [QR tab] [Pairing tab]
  QR tab:    SSE → canvas QR → auto-close on connected event
  Pairing:   phone input → "Get Code" → display 8-digit monospace code → auto-close
```

SSE event types the frontend handles: `{ type: 'qr', data: string }` · `{ type: 'code', data: string }` · `{ type: 'connected' }` · `{ type: 'error', message: string }`.

### 17.4  `/dashboard/auto-reply/[accountId]`

```
[card: Auto-Reply]
  [FeatureToggle — Auto-Reply ON/OFF]
  [textarea — fixed reply text]
  [MediaUploader — image/audio/video, shows preview after upload]
  [btn-primary "Save"]

[card: Keyword Replies — only shown when Auto-Reply is ON]
  [FeatureToggle — Keyword Replies ON/OFF]
  [KeywordTable]
    keyword | match (exact/contains) | reply preview | Edit Delete
  [btn-secondary "+ Add Keyword Rule"]
  → inline add row: keyword input | match select | text + optional media | Save Cancel
```

### 17.5  `/dashboard/follow-up/[accountId]`

```
[card: Follow-Up]
  [FeatureToggle — Follow-Up ON/OFF]
  [Delay: number input + "days of silence" label, default 14]
  [textarea — follow-up message]
  [MediaUploader — optional]
  [stat: "X contacts currently eligible"]
  [btn-primary "Save"]
```

### 17.6  `/dashboard/bulk/[accountId]`

```
[card: Bulk Controls]
  [FeatureToggle — Bulk Messaging ON/OFF]
  [Daily limit: range slider 1–200 + number display, default 30]
  [progress: "23 of 50 sent today" + progress bar]
  [btn-secondary "Pause Today" — sets daily_limit to 0 until midnight]

[card: Contacts]
  [btn-primary "Add Contact"]  [btn-secondary "Import CSV"]
  [ContactTable — cursor-paginated]
    phone | name | status badge | added date | [Delete]
```

**CSVImport modal**: drag-drop .csv or .xlsx/.xls → POST `/contacts/import` → server parses with `xlsx`, returns `{ imported: N, skipped: N }` → show result toast.

### 17.7  `/dashboard/settings`

```
[card: Account]
  [email input + "Save Email" btn]
  [new password input + "Save Password" btn]

[card: Danger Zone — surface-2 border border-danger/30]
  [btn-secondary "Delete Account" — opens ConfirmModal]
```

---

## 18. Astro project structure

```
frontend/
├── astro.config.mjs          — output: 'static', integrations: [preact()], vite: [tailwindcss()]
├── tailwind.config.mjs       — Framer tokens (§16)
├── package.json
├── public/
│   └── fonts/                — self-hosted Mona Sans + Inter Variable
└── src/
    ├── layouts/
    │   ├── Base.astro         — <html lang="en">, head, fonts, global CSS vars
    │   └── Dashboard.astro    — nav + sidebar shell + <slot />
    ├── pages/
    │   ├── index.astro                              — login
    │   └── dashboard/
    │       ├── index.astro                          — overview
    │       ├── accounts.astro
    │       ├── auto-reply/[accountId].astro
    │       ├── follow-up/[accountId].astro
    │       ├── bulk/[accountId].astro
    │       └── settings.astro
    ├── components/                                  — all Preact (client:load unless noted)
    │   ├── LoginForm.tsx
    │   ├── AccountList.tsx
    │   ├── AccountModal.tsx
    │   ├── QRDisplay.tsx       — SSE → qrcode npm → canvas
    │   ├── PairingFlow.tsx
    │   ├── FeatureToggle.tsx   — generic, reused everywhere
    │   ├── MediaUploader.tsx   — drag-drop → POST /api/media/upload → preview
    │   ├── FixedReplyForm.tsx
    │   ├── KeywordTable.tsx
    │   ├── FollowUpForm.tsx
    │   ├── BulkControls.tsx    — toggle + slider + progress bar
    │   ├── ContactTable.tsx    — cursor-paginated
    │   ├── CSVImport.tsx
    │   ├── StatsGrid.tsx       — client:visible (below fold on desktop)
    │   ├── FeatureCards.tsx    — spotlight cards with live status
    │   └── ConfirmModal.tsx    — reusable destructive-action dialog
    └── lib/
        ├── api.ts              — fetch wrapper: injects JWT, 401→refresh→retry
        ├── auth.ts             — localStorage JWT store + expiry check
        └── types.ts            — TS types matching backend Zod schemas
```

**Auth guard**: Each `dashboard/*.astro` page has an inline `<script>` in `<head>` that redirects to `/` if no JWT in localStorage. This is a UX guard only — all actual protection is the Bearer JWT on the API.

---

## 19. Full dependency list

### Backend (root `package.json`)

```json
"dependencies": {
  "@whiskeysockets/baileys": "^7.0.0-rc13",
  "dotenv": "^17.x",
  "pino": "^10.x",              // Fastify uses Pino natively — keep for standalone logger
  "pino-pretty": "^13.x",
  // ── HTTP (Fastify v5 ecosystem) ──────────────────────────────
  "fastify": "^5.x",
  "@fastify/helmet": "^13.x",   // security headers
  "@fastify/cors": "^10.x",
  "@fastify/rate-limit": "^10.x",
  "@fastify/multipart": "^9.x", // replaces multer — file/CSV/Excel uploads
  "@fastify/sensible": "^6.x",  // standard HTTP errors (404, 400, etc.)
  "fastify-type-provider-zod": "^4.x",  // Zod ↔ Fastify schema integration
  // ── Database ─────────────────────────────────────────────────
  "better-sqlite3": "^11.x",
  "drizzle-orm": "^0.44.x",
  // ── Validation ───────────────────────────────────────────────
  "zod": "^3.x",
  "drizzle-zod": "^0.7.x",
  // ── Auth ─────────────────────────────────────────────────────
  "jose": "^5.x",
  "argon2": "^0.43.x",
  // ── Media / Files ────────────────────────────────────────────
  "cloudinary": "^2.x",
  "xlsx": "^0.18.x",           // parses both CSV and Excel — covers "csv/excel" requirement
  "qrcode": "^1.x"
},
"devDependencies": {
  "tsx": "^4.x",
  "typescript": "^6.x",
  "drizzle-kit": "^0.31.x",
  "@types/node": "^26.x",
  "@types/better-sqlite3": "^7.x",
  "@types/qrcode": "^1.x",
  "vitest": "^3.x"            // unit + integration tests (fastify, jose, argon2, zod ship own types)
}
```

### Frontend (`frontend/package.json`)

```json
"dependencies": {
  "astro": "^5.x",
  "@astrojs/preact": "^4.x",
  "preact": "^10.x",
  "tailwindcss": "^4.x",          // v4 — CSS-first config
  "@tailwindcss/vite": "^4.x",    // official Vite plugin for Tailwind v4
  "qrcode": "^1.x"
}
```

---

## 20. Testing strategy (TDD where it counts)

### Philosophy

TDD is applied **surgically**, not blanket. The rule: write the test first only where a function has clear inputs/outputs and the logic is complex enough that tests are faster to verify than manual checking. Don't TDD what you can't control (Baileys, Cloudinary, SSE).

### Test runner: Vitest

```json
// package.json scripts
"test":     "vitest run",
"test:watch": "vitest"
```

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { environment: 'node', globals: true },
});
```

### What gets TDD (test file written BEFORE implementation):

| File | Test file | What to test |
|---|---|---|
| `src/auth/jwt.ts` | `src/auth/jwt.test.ts` | signAccess, verifyAccess, expired token rejects, wrong secret rejects |
| `src/baileys/inbound.ts` | `src/baileys/inbound.test.ts` | fixed_reply_sent=false → enqueue fixed; fixed_reply_sent=true + keyword match → enqueue keyword; no match → nothing enqueued |
| `src/engine/bulk-drip.ts` | `src/engine/bulk-drip.test.ts` | sent_today >= daily_limit → 0 batch; remaining=2 → batch=2; RANDOM pick verified |
| `src/engine/follow-up.ts` | `src/engine/follow-up.test.ts` | last_inbound_at within delay → skip; beyond delay + followup_sent=false → enqueue |
| `src/api/routes/auth.ts` | `src/api/routes/auth.test.ts` | Integration: POST /login with wrong password → 401; correct → returns tokens; GET /me without token → 401 |
| `src/api/routes/contacts.ts` | `src/api/routes/contacts.test.ts` | Integration: import CSV → N rows; import same numbers again → skipped (unique constraint) |

### What does NOT get TDD:

| Layer | Why |
|---|---|
| `src/baileys/manager.ts` | Can't unit test without mocking all of Baileys — mock cost > benefit |
| `src/storage/cloudinary.ts` | External API — testing the mock teaches nothing |
| `src/engine/sender-loop.ts` | Stateful timer loop, depends on live Baileys socket |
| Frontend Preact components | Dashboard UI — visual check is faster and more reliable |
| SSE stream handlers | Stateful, event-driven, hard to isolate |

### Integration test pattern (Fastify `app.inject()`)

Fastify's built-in test injection makes API integration tests zero-friction — no real HTTP server, no ports, no network:

```ts
// src/api/routes/auth.test.ts
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildApp } from '../app';  // factory function, not a singleton
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createTestDb } from '../../db/test-utils'; // creates :memory: SQLite

describe('POST /api/auth/login', () => {
  let app: ReturnType<typeof buildApp>;

  beforeAll(async () => {
    const db = createTestDb();  // in-memory SQLite, runs migrations
    app = buildApp(db);         // app takes db as dependency, not module-level import
    await app.ready();
  });

  afterAll(() => app.close());

  it('returns 401 for wrong password', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/auth/login',
      payload: { email: 'x@x.com', password: 'wrong' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns tokens for correct credentials', async () => {
    // seed test client first via db directly
    const res = await app.inject({
      method: 'POST', url: '/api/auth/login',
      payload: { email: 'test@test.com', password: 'correct' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveProperty('accessToken');
  });
});
```

**Key pattern**: `buildApp(db)` — the Fastify app is a factory function that accepts the database as a parameter, not a module-level import. This lets tests inject an in-memory SQLite DB without touching `data/bot.db`.

```ts
// src/db/test-utils.ts
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';

export function createTestDb() {
  const sqlite = new Database(':memory:');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: './drizzle/migrations' });
  return db;
}
```

### TDD workflow per build block

For each business logic file:
```
1. Write src/[module]/[file].test.ts  — define expected behaviour as failing tests
2. Run: npm test  →  all tests fail (expected)
3. Write src/[module]/[file].ts  →  make tests pass, nothing more
4. Run: npm test  →  all pass
5. Commit
```

For API route files: write the integration test first, then implement the route.

---

## 21. Environment variables

### Backend `.env`

```bash
PORT=3001
NODE_ENV=development

JWT_SECRET=<64-char hex — generate: openssl rand -hex 32>
JWT_REFRESH_SECRET=<64-char hex — different from JWT_SECRET>
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=30d

DB_PATH=./data/bot.db

CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

AUTH_DIR=./auth
LOG_LEVEL=info

# CORS — set to Cloudflare Pages URL in production
CORS_ORIGIN=http://localhost:4321

# Seed script only — remove after first run
SEED_EMAIL=your@email.com
SEED_PASSWORD=changeme
```

### Frontend `frontend/.env`

```bash
PUBLIC_API_URL=http://localhost:3001   # dev
# Production: https://your-tunnel.cloudflare.com or https://yourdomain.com
```

---

## 22. Build order — dependency-ordered, file by file

### Why this order

One hard gate exists: **WhatsApp must be connected before any messaging feature can be tested.**

Rule applied within each block: **backend route first → curl-verify → then build frontend component**. Never build a UI against an unproven API.

### Local dev (two terminals)

```bash
# Terminal 1 — always running
npm run dev       # tsx watch src/index.ts — port 3001

# Terminal 2 — start after Block 3 frontend scaffold
cd frontend && npm run dev   # Astro dev server — port 4321
```

---

### Block 1 — Foundation (backend only)

Target: `GET /health` returns 200. `data/bot.db` created with all tables.

```
[1]  package.json          — add all new backend deps (see §19); add scripts:
                              "test": "vitest run", "test:watch": "vitest"
[1b] vitest.config.ts      — environment: 'node', globals: true
[1c] src/db/test-utils.ts  — createTestDb(): in-memory SQLite + migrate
                              (written now so all test files can import it)
[2]  drizzle.config.ts     — dialect: 'sqlite', schema: './src/db/schema.ts',
                              out: './drizzle/migrations', dbCredentials: { url: DB_PATH }
[3]  src/db/schema.ts      — all 10 tables with correct Drizzle column types,
                              integer({ mode:'boolean' }) for booleans,
                              integer({ mode:'timestamp_ms' }) for dates,
                              FK references with onDelete actions,
                              index() on all FK columns and hot WHERE columns
[4]  src/db/client.ts      — singleton: BetterSQLite3(DB_PATH),
                              drizzle(sqlite, { schema }),
                              pragmas: WAL, foreign_keys=ON, busy_timeout=5000
     → RUN: npx drizzle-kit generate
     → RUN: npx drizzle-kit migrate    (creates data/bot.db)
[5]  src/api/app.ts        — Fastify({ logger: pinoInstance }),
                              setValidatorCompiler + setSerializerCompiler (zod provider),
                              register: @fastify/helmet, @fastify/cors, @fastify/rate-limit,
                              @fastify/sensible, @fastify/multipart,
                              GET /health → { ok: true }
[6]  src/index.ts          — app.listen({ port: PORT }), keep old Baileys logic commented
                              (replaced in Block 3)
```

**Verify**: `curl http://localhost:3001/health` → `{"ok":true}`

---

### Block 2 — Auth (backend + frontend)

Target: Login from browser, JWT stored, all subsequent requests authenticated.

Backend (TDD — test file first for jwt and auth routes):
```
[7a] src/auth/jwt.test.ts              — TDD: write tests first:
                                          signAccess returns string, verifyAccess returns clientId,
                                          expired token throws, wrong secret throws
[7]  src/auth/jwt.ts                   — signAccess(clientId), signRefresh(clientId),
                                          verifyAccess(token), verifyRefresh(token)
                                          → run: npm test → all pass before moving on
[8a] src/api/routes/auth.test.ts       — TDD: POST /login wrong password → 401,
                                          POST /login correct → { accessToken, refreshToken },
                                          GET /me no token → 401, GET /me valid → { id, email }
[8]  src/api/routes/auth.ts            — Fastify plugin: POST /login, POST /refresh, GET /me
                                          login: argon2.verify, signAccess+signRefresh,
                                                 store refresh_token in clients table
                                          refresh: verify refresh token via jose, issue new access
                                          me: protected — return { id, email }
[9]  src/api/hooks/authenticate.ts    — Fastify onRequest hook (not Express middleware):
                                          extract Bearer, jose.jwtVerify,
                                          attach request.clientId, throw 401 via @fastify/sensible
[10] src/api/app.ts                   — app.register(authPlugin, { prefix: '/api/auth' })
```

**Curl verify**:
```bash
# First: insert a test client directly into SQLite
sqlite3 data/bot.db "INSERT INTO clients(email,password_hash) VALUES('test@x.com', '\$2b\$10\$...')"
# Or use seed script: npx tsx src/seed.ts (add SEED_EMAIL + SEED_PASSWORD to .env first)

curl -X POST localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"test@x.com","password":"yourpassword"}'
# → { accessToken: "...", refreshToken: "..." }
```

Frontend scaffold (one-time setup):
```
[11] cd frontend
     npm create astro@latest -- --template minimal --no-install
     npm install
     npx astro add preact
     npm install tailwindcss @tailwindcss/vite   — Tailwind v4 (no config file)
     → add vite: { plugins: [tailwindcss()] } to astro.config.mjs manually
[12] frontend/src/styles/global.css    — @import "tailwindcss"; + full @theme {} block (§16)
     → import this in Base.astro
[13] frontend/.env                     — PUBLIC_API_URL=http://localhost:3001
[14] frontend/src/layouts/Base.astro   — <html lang="en">, head: title, font links,
                                          <meta name="color-scheme" content="dark">,
                                          <body class="bg-canvas text-ink font-body">
```

Frontend auth files:
```
[15] frontend/src/lib/types.ts         — Client, Account, Feature, KeywordRule, etc.
[16] frontend/src/lib/auth.ts          — getToken(), setToken(), clearToken(),
                                          getRefreshToken(), isExpired()
[17] frontend/src/lib/api.ts           — apiFetch(path, options):
                                          1. attach Authorization header
                                          2. on 401: call /auth/refresh, retry once
                                          3. on second 401: clearToken(), redirect to /
[18] frontend/src/components/LoginForm.tsx  — email + password, calls api.ts,
                                              on success: setToken(), router.push('/dashboard')
[19] frontend/src/pages/index.astro    — <LoginForm client:load />,
                                          inline script: if token exists → redirect /dashboard
```

**Verify**: Open `http://localhost:4321`, log in → redirected (404 on /dashboard — expected).

---

### Block 3 — Baileys manager + Accounts (backend + frontend)

Target: Add a WhatsApp account, scan QR from browser, status → "connected".

This is the highest-complexity block. The SSE stream is the trickiest part.

Backend:
```
[20] src/baileys/manager.ts     — Map<accountId, { sock, qrListeners: Response[] }>
                                   startAccount(id): loads session, creates socket,
                                     on QR → broadcasts to qrListeners as SSE chunk,
                                     on connection open → updates DB status='connected',
                                                          sends { type:'connected' } to listeners,
                                                          clears listeners
                                     on close → reconnect logic (5s backoff, unless loggedOut)
                                   stopAccount(id): sock.logout or sock.end, remove from map
                                   addQRListener(id, res): push SSE response to listeners array
                                   requestPairingCode(id, phone): sock.requestPairingCode(phone)
[21] src/api/routes/accounts.ts — GET    /api/accounts
                                   POST   /api/accounts
                                   DELETE /api/accounts/:id
                                   GET    /api/accounts/:id/status
                                   GET    /api/accounts/:id/qr
                                     NOTE: SSE in Fastify uses reply.raw (the underlying
                                     Node.js http.ServerResponse) — set headers on reply.raw,
                                     write chunks to reply.raw, call reply.hijack() to prevent
                                     Fastify from closing the response automatically
                                   POST   /api/accounts/:id/pair   (body: {phone} → {code})
[22] src/api/app.ts             — mount accounts routes
[23] src/index.ts               — on startup: query accounts WHERE status='connected',
                                   call manager.startAccount for each
                                   (replaces old SESSIONS loop — remove old Baileys code)
```

Frontend:
```
[24] frontend/src/layouts/Dashboard.astro    — sticky nav + fixed sidebar + slot,
                                               inline auth guard script in <head>
[25] frontend/src/components/FeatureToggle.tsx — generic: checked, onChange, label
[26] frontend/src/components/QRDisplay.tsx   — opens SSE to /api/accounts/:id/qr,
                                               on { type:'qr' }: render to <canvas> via qrcode npm,
                                               on { type:'connected' }: call onConnected prop
[27] frontend/src/components/PairingFlow.tsx — phone input → POST /pair → show 8-digit code,
                                               poll /status until connected, call onConnected
[28] frontend/src/components/AccountModal.tsx — QR tab | Pairing tab, onConnected → close + refresh
[29] frontend/src/components/AccountList.tsx  — fetch /api/accounts, render cards, open modal
[30] frontend/src/pages/dashboard/accounts.astro  — <AccountList client:load />
```

**Verify (the gate)**:
1. Open `http://localhost:4321/dashboard/accounts`
2. Click "Add Account" → label "test" → Continue → QR tab → QR renders in browser
3. Scan with WhatsApp → modal closes, status badge shows "Connected" ✓

---

### Block 4 — Auto-Reply (backend + frontend)

Target: Incoming message → correct two-tier reply sent with the right media.

Backend:
```
[31a] src/baileys/inbound.test.ts — TDD first:
                                    fixed_reply_sent=false → enqueues fixed reply + marks true
                                    fixed_reply_sent=true + keyword match → enqueues keyword reply
                                    fixed_reply_sent=true + no match → nothing enqueued
                                    any message → last_inbound_at updated, followup_sent reset
[31] src/baileys/inbound.ts      — extract pure handleInbound(db, accountId, jid, text) function
                                    (testable without Baileys — sock.sendMessage called separately)
                                    registered in manager.ts: sock.ev.on('messages.upsert')
                                    filters: type='notify', !fromMe, !group
[32] src/engine/sender-loop.ts   — setInterval(5000):
                                    SELECT outbound_queue WHERE status='pending'
                                      AND scheduled_at <= now()
                                      ORDER BY priority, scheduled_at LIMIT 5 per account
                                    for each: mark 'sending', jitter delay (3–12s random),
                                    sock.sendMessage(jid, payload), mark 'sent'/'failed',
                                    insert message_log row
                                    retry: retry_count++, backoff, re-queue up to 3 times
[33] src/storage/cloudinary.ts   — upload(buffer, folder, resourceType): uses cloudinary v2 SDK
                                    returns { url: string, type: 'image'|'audio'|'video' }
[34] src/api/routes/media.ts     — POST /api/media/upload:
                                    @fastify/multipart: request.file(), max 50MB,
                                    detect mimetype → resourceType,
                                    cloudinary.upload → return { url, type }
[35] src/api/routes/features.ts  — GET  /api/accounts/:id/features
                                    PUT  /api/accounts/:id/features/:key
                                      body: { enabled: bool, config?: object }
[36] src/api/routes/auto-reply.ts — GET/PUT /api/accounts/:id/auto-reply/fixed
                                     GET/POST/PUT/DELETE /api/accounts/:id/keywords
[37] src/api/app.ts              — mount all new routes
[38] src/index.ts                — start sender loop on startup
```

Frontend:
```
[39] frontend/src/components/MediaUploader.tsx    — drag-drop zone, POST /media/upload,
                                                    show preview (img or audio player)
[40] frontend/src/components/FixedReplyForm.tsx   — text + MediaUploader, PUT fixed reply
[41] frontend/src/components/KeywordTable.tsx     — list rows, inline add/edit form,
                                                    exact/contains select
[42] frontend/src/pages/dashboard/auto-reply/
         [accountId].astro                        — <FixedReplyForm /> + <KeywordTable />
```

**Verify**:
1. Configure text + image as fixed reply, enable auto-reply
2. Send WhatsApp message to bot → receive text + image ✓
3. Configure keyword "price", send "price" message → receive keyword reply ✓
4. Send "random" message → nothing sent ✓

---

### Block 5 — Follow-Up (backend + frontend)

Target: Eligible contact (14+ day silence) receives one follow-up message.

Backend:
```
[43a] src/engine/follow-up.test.ts — TDD first:
                                    contact within delay_days → not enqueued
                                    contact beyond delay_days + followup_sent=false → enqueued
                                    contact beyond delay but followup_sent=true → not enqueued
[43] src/engine/follow-up.ts     — extract pure getEligibleFollowUps(db, now) function (testable)
                                    setInterval(3_600_000) calls it and enqueues results
[44] src/api/routes/follow-up.ts — GET/PUT /api/accounts/:id/follow-up
[45] src/api/app.ts + src/index.ts — mount + start scheduler
```

Frontend:
```
[46] frontend/src/components/FollowUpForm.tsx
[47] frontend/src/pages/dashboard/follow-up/[accountId].astro
```

**Verify**: Manually set `last_inbound_at` to 15 days ago in SQLite, enable follow-up, trigger scheduler manually (`node -e "require('./dist/engine/follow-up').runFollowUp()"`), confirm message received ✓.

---

### Block 6 — Bulk Messaging (backend + frontend)

Target: Contacts drip at human pace, respect daily cap, new contacts included automatically.

Backend:
```
[48a] src/engine/bulk-drip.test.ts — TDD first:
                                    sent_today >= daily_limit → getBatch returns []
                                    remaining=2 → getBatch returns 2 rows max
                                    daily_limit=0 (paused) → getBatch returns []
                                    contacts returned in random order (not insertion order)
[48] src/engine/bulk-drip.ts     — extract pure getBatch(db, accountId, now) function (testable)
                                    setInterval(120_000) calls it and enqueues results
[49a] src/api/routes/contacts.test.ts — TDD: import 3-row CSV → { imported: 3, skipped: 0 }
                                      re-import same file → { imported: 0, skipped: 3 }
                                      import .xlsx file → same result
[49] src/api/routes/contacts.ts  — GET  /api/accounts/:id/contacts  (cursor-paginated)
                                    POST /api/accounts/:id/contacts  (single — { phone, name? })
                                    POST /api/accounts/:id/contacts/import
                                      → @fastify/multipart streams file buffer
                                      → xlsx.read(buffer) handles both .csv and .xlsx/.xls
                                      → bulk INSERT with onConflictDoNothing (skip duplicates)
                                    DELETE /api/accounts/:id/contacts/:cid
[50] src/api/routes/bulk.ts      — GET /api/accounts/:id/bulk/stats
                                    PUT /api/accounts/:id/bulk/pause  (sets daily_limit to 0)
[51] src/api/app.ts + src/index.ts — mount + start scheduler
```

Frontend:
```
[52] frontend/src/components/BulkControls.tsx     — toggle + slider (1–200) + progress bar
[53] frontend/src/components/ContactTable.tsx     — cursor-paginated list
[54] frontend/src/components/CSVImport.tsx        — drag-drop, preview, import
[55] frontend/src/components/ConfirmModal.tsx     — reusable confirm dialog
[56] frontend/src/pages/dashboard/bulk/[accountId].astro
```

**Verify**:
1. Import 5 contacts via CSV ✓
2. Set daily limit 3, enable bulk
3. Wait 2 min → 3 messages sent, contacts marked 'sent' ✓
4. Add 2 more contacts → picked up on next tick ✓
5. When cap reached, verify no more sends that day ✓

---

### Block 7 — Dashboard + Stats + Settings (frontend + one backend route)

Target: Overview page shows live data. Settings page works.

Backend:
```
[57] src/api/routes/stats.ts     — GET /api/accounts/:id/stats
                                    { messages_today, bulk_sent_today, bulk_daily_limit,
                                      bulk_pending, followups_sent, queue_depth }
[58] src/api/app.ts              — mount
```

Frontend:
```
[59] frontend/src/components/StatsGrid.tsx      — 3 stat cards, client:visible
[60] frontend/src/components/FeatureCards.tsx   — spotlight cards with live status
[61] frontend/src/pages/dashboard/index.astro   — overview
[62] frontend/src/pages/dashboard/settings.astro — email/password change + account delete
```

---

### Block 8 — Seed + Deploy

```
[63] src/seed.ts                 — inserts first client + auth/bot2 account (see §22)
[64] ecosystem.config.js         — max_memory_restart: '700M'
[65] .env.example                — all variables documented
[66] .gitignore                  — data/bot.db, auth/, .env, frontend/.env, node_modules/
```

Deploy: follow §23.

---

### Two edge cases to implement during build (flagged now, not forgotten later)

1. **Sender-loop overlap guard**: `setInterval(5000)` can fire before the previous batch finishes if sends take >5s. Add a `let isRunning = false` flag at the top of the loop — if true, skip the tick; reset to false when the batch completes.

2. **Startup cleanup of stuck rows**: If the process crashes mid-send, `outbound_queue.status` and `bulk_contacts.status` rows stay stuck at `'sending'` forever. On startup (before starting schedulers), run:
   ```sql
   UPDATE outbound_queue SET status='pending' WHERE status='sending';
   UPDATE bulk_contacts SET status='pending' WHERE status='sending';
   ```
   Both are 2 lines in `src/index.ts` and prevent silent permanent failures.

---

### Verification checkpoints

| After block | Gate |
|---|---|
| 1 | `GET /health` → 200, `data/bot.db` exists with all tables |
| 2 | Login from browser, JWT in localStorage, `/api/auth/me` returns client |
| 3 | **WhatsApp account connected via QR or pairing code from browser UI** |
| 4 | Auto-reply: fixed reply on first message · keyword reply on trigger · silence otherwise |
| 5 | Follow-up sent to eligible contact |
| 6 | Bulk drip respects daily cap · new contacts picked up automatically |
| 7 | Dashboard stats update live |
| 8 | VPS running new system · auth/bot2 alive without re-scanning |

---

## 23. Deployment procedure

### Tool clarity: Wrangler vs cloudflared

| Tool | What it does | When you use it |
|---|---|---|
| `wrangler` | Deploys to Cloudflare Pages, manages secrets/env vars | Frontend deploy + env var management |
| `cloudflared` | Cloudflare Tunnel — exposes VPS port as HTTPS URL | API tunnel (VPS → public HTTPS) |

These are two separate CLIs. Both are Cloudflare products but serve different purposes.

---

### Step 1 — API tunnel (VPS → HTTPS) — one-time setup

Run on VPS via SSH:

```bash
# Install cloudflared
wget -q https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb
sudo dpkg -i cloudflared-linux-amd64.deb

# Authenticate (opens browser for one-time login)
cloudflared tunnel login

# Create a named tunnel
cloudflared tunnel create whatsapp-api

# Route your domain to this tunnel  (requires a domain in your Cloudflare account)
cloudflared tunnel route dns whatsapp-api api.yourdomain.com

# Install as a systemd service so it auto-starts
cloudflared service install

# Verify
cloudflared tunnel info whatsapp-api
```

Your backend is now reachable at `https://api.yourdomain.com` → VPS port 3001, with auto TLS and zero firewall changes.

---

### Step 2 — Frontend deploy (Cloudflare Pages via Wrangler) — one-time setup

```bash
# Authenticate Wrangler (one-time)
wrangler login

# Create the Pages project
wrangler pages project create whatsapp-bot-frontend

# Set the API URL secret (reads from stdin — paste your tunnel URL)
wrangler pages secret put PUBLIC_API_URL --project-name whatsapp-bot-frontend
# → type: https://api.yourdomain.com
```

---

### First full deploy

```bash
# ── LOCAL: build and deploy frontend ────────────────────────────────────
cd frontend
npm run build                            # outputs to frontend/dist/

wrangler pages deploy dist \
  --project-name whatsapp-bot-frontend   # uploads dist/ to Cloudflare Pages

# ── VPS: deploy backend ──────────────────────────────────────────────────
# Stop current bot
pm2 stop whatsapp-bot

# Copy new code
scp -i ~/work/server/mumbai.pem -r src/ dist/ package.json tsconfig.json \
    drizzle.config.ts ecosystem.config.js \
    prisonbreak@40.81.245.115:~/whatsapp-bot/

# On VPS:
npm install --omit=dev
npm run build
npx drizzle-kit migrate                  # creates data/bot.db with all tables

# Seed — run ONCE (imports auth/bot2 as first account)
SEED_EMAIL=your@email.com SEED_PASSWORD=yourpass npx tsx src/seed.ts

# Set .env on VPS (JWT secrets, Cloudinary keys, CORS_ORIGIN)
# Generate JWT secrets: openssl rand -hex 32

pm2 start ecosystem.config.js
pm2 save
pm2 logs whatsapp-bot    # confirm: "Fastify listening on port 3001" and "Connected to WhatsApp"
```

---

### Subsequent deploys

```bash
# Frontend (from local)
cd frontend && npm run build
wrangler pages deploy dist --project-name whatsapp-bot-frontend

# Backend (from local → VPS)
npm run build
scp -i ~/work/server/mumbai.pem -r dist/ prisonbreak@40.81.245.115:~/whatsapp-bot/
ssh -i ~/work/server/mumbai.pem prisonbreak@40.81.245.115 \
  "cd ~/whatsapp-bot && npx drizzle-kit migrate && pm2 restart whatsapp-bot"
```

---

### Update env vars (Wrangler, no dashboard needed)

```bash
# Add or update any Pages env var from terminal
wrangler pages secret put PUBLIC_API_URL --project-name whatsapp-bot-frontend

# List current secrets
wrangler pages secret list --project-name whatsapp-bot-frontend
```

---

## 24. Seed script (`src/seed.ts`)

Runs once after first migration. Inserts the first client and imports `auth/bot2`.

```typescript
// npx tsx src/seed.ts
import { db } from './db/client';
import { clients, accounts, accountFeatures } from './db/schema';
import argon2 from 'argon2';

const email    = process.env.SEED_EMAIL!;
const password = process.env.SEED_PASSWORD!;

if (!email || !password) {
  console.error('Set SEED_EMAIL and SEED_PASSWORD in .env');
  process.exit(1);
}

const hash = await argon2.hash(password);

const [client] = db.insert(clients)
  .values({ email, passwordHash: hash })
  .returning()
  .all();

const [account] = db.insert(accounts)
  .values({
    clientId:    client.id,
    phoneLabel:  'bot2 (imported)',
    status:      'connected',
    sessionPath: 'auth/bot2',
  })
  .returning()
  .all();

const featureDefaults = [
  { featureKey: 'auto_reply',    enabled: false, configJson: {} },
  { featureKey: 'keyword_reply', enabled: false, configJson: {} },
  { featureKey: 'follow_up',     enabled: false, configJson: { delay_days: 14 } },
  { featureKey: 'bulk_message',  enabled: false, configJson: { daily_limit: 30 } },
];

db.insert(accountFeatures)
  .values(featureDefaults.map(f => ({ accountId: account.id, ...f })))
  .run();

console.log(`Seeded: ${email} · account "${account.phoneLabel}" (id=${account.id})`);
console.log('Remove SEED_EMAIL and SEED_PASSWORD from .env after this run.');
```
