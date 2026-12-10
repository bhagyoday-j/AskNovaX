# AskNovaX

AskNovaX is a multi-tenant AI customer-support platform. Each business ingests its own knowledge
(FAQs, pasted text, PDFs), embeds it locally, and answers website visitors from an embeddable
Shadow-DOM widget. When the AI cannot help — or the visitor asks — the conversation moves to a human
agent in the same thread, with live updates in both the widget and the admin dashboard.

Everything is JavaScript: an Express API backed by PostgreSQL + pgvector, a Next.js (App Router)
dashboard, and a dependency-free widget.

## Features

**AI support widget**
- Grounded answers with inline `[n]` citations and a source list.
- Local embeddings (`Xenova/all-MiniLM-L6-v2`, 384-d) — no embedding API key.
- Fixed fallback plus an `unanswered_questions` record when retrieval is empty or the model says it
  cannot answer; the LLM is skipped entirely when nothing relevant is found.
- Automatic human handover when the knowledge base cannot answer (configurable per workspace),
  plus an explicit “Talk to a human” action.
- Live agent replies and status banners via SSE, history restore, deduplicated delivery,
  retry-safe messages, launcher position and unread badge. Shadow DOM isolates all styles.

**Business dashboard** (`apps/dashboard`)
- Sign-in, self-service registration/onboarding and session management.
- Overview with real stats, recent conversations and unanswered questions.
- Conversation inbox: search, status/mode filters, pagination, transcript, live updates, take over,
  send replies, return control to the AI, resolve/reopen, unread counts.
- Knowledge base: FAQ, pasted text and PDF upload, document status, reindex, delete.
- Widget settings: display name, greeting, colours, launcher position, allowed domains, install
  snippet and widget key.
- Usage & analytics: messages, AI/human handling, tokens, estimated cost, daily breakdown, model
  and document-type breakdown.
- Super admin console: platform stats, business directory and detail, suspend/reactivate, user
  management (create, status, password reset), audit log, system health.

**Platform**
- Multi-tenancy enforced in every query; admin tokens carry a business scope, platform tokens a
  separate scope. Cross-tenant reads/writes return 404/403.
- HMAC-signed bearer tokens, password hashing, rate limits, strict security headers and CORS,
  origin allowlists for widget keys, request ids and structured logs.
- Idempotent customer messages (`client_message_id`), serialized AI generation per conversation.
- Token usage and estimated cost accounting from provider usage or a character estimate; costs are
  explicitly labelled estimated, never billed.
- Health endpoints for liveness/readiness and graceful shutdown.

## Repository layout

```
apps/api                Express API, ingestion worker, SSE, chat pipeline
apps/widget             loader.js + widget.js (no build step)
apps/dashboard          Next.js dashboard (App Router, JSX, plain CSS)
apps/test-site          Static demo page used by the API at /demo/
packages/database       Migrations (001–004), migrate runner, idempotent seed
scripts                 dev.mjs, verify-day2.mjs, verify-day3.mjs, browser-check.mjs
```

## Quick start (local)

Prerequisites: Node.js 22+, PostgreSQL 16 with pgvector, and an OpenAI-compatible LLM API key.

```bash
npm install
cp .env.example .env        # set DATABASE_URL, AUTH_SECRET, LLM_API_KEY/LLM_MODEL
npm run migrate
npm run seed
npm run dev                 # API :3000 + dashboard :3001 together
```

Or run them separately with `npm run dev:api` and `npm run dev:web`. Production-style start:
`npm run build`, `npm start` (API), `npm run start:web` (dashboard).

URLs:

| URL | Purpose |
|---|---|
| <http://localhost:3001> | Business dashboard |
| <http://localhost:3001/super/login> | Super admin console |
| <http://localhost:3000/demo/> | Demo website with the embedded widget |
| <http://localhost:3000/widget/loader.js> | Widget loader |
| <http://localhost:3000/api/health> | API health |

### Seeded accounts

| Scope | Email | Password |
|---|---|---|
| Business admin (demo) | `admin@demo.test` | `SEED_ADMIN_PASSWORD` (`demo1234`) |
| Business admin (second tenant) | `admin@contoso.test` | `SEED_ADMIN_PASSWORD` |
| Super admin | `super@asknovax.test` | `SEED_SUPER_ADMIN_PASSWORD` (`demo1234`) |

Seeded widget keys: `demo-widget-key` and `contoso-widget-key`. Passwords are development defaults
only — change them outside local demos.

## How the pieces fit

### Answer flow

`POST /api/widget/messages` (SSE) with `{ widgetKey, message, conversationId?, visitorId?,
clientMessageId? }`:

1. Validate the widget key, origin allowlist, conversation ownership and rate limits.
2. Embed the question locally and search that business's chunks only.
3. If nothing clears `RAG_MIN_SIMILARITY`, stream a fixed fallback, record the unanswered question,
   and auto-request a human when handover is enabled — no LLM call.
4. Otherwise stream `sources` and `token` events, then persist the assistant message with citations,
   tokens and latency.
5. A duplicate `clientMessageId` replays the stored answer instead of generating again. AI
   generation is serialized per conversation with an in-process lock.
6. `done` reports `answered`, mode, usage and sources. When a human is handling the thread, the AI is
   never invoked.

Events supported by the widget stream: `meta`, `sources`, `token`, `done`, `noanswer`, `handover`,
`error`. Live streams (`/api/widget/events`, `/api/admin/events`) emit `ready`, `message.created`,
`conversation.updated`, `handover.requested`, `handover.accepted`, `settings.updated` and use
`Last-Event-ID` replay for reconnects. A freshly opened dashboard starts from “now” to avoid
replaying old activity.

### Conversation states

The database stores `ai_active`, `waiting_for_human`, `human_active`, `closed`. The dashboard maps
these to *AI active*, *Human requested*, *Human active*, *Resolved*. Takeover moves the thread to
`human_active`; returning control moves it back to `ai_active`; resolving sets `closed`.

### Usage and cost

`usage_logs` records per-message prompt/completion/embedding tokens, latency and an estimated cost.
Provider-reported usage is used when available; otherwise tokens are estimated from characters.
Rates come from `LLM_PROMPT_PRICE_PER_1M`, `LLM_COMPLETION_PRICE_PER_1M` and
`EMBEDDING_PRICE_PER_1M`. Treat all amounts as estimates.

## API surface

Authentication: `Authorization: Bearer <token>`. Business tokens only work on `/api/admin/*`,
platform tokens only on `/api/platform/*`.

| Area | Routes |
|---|---|
| Auth | `POST /api/auth/register`, `GET /api/auth/status` |
| Business | `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me`, `GET /api/admin/stats`, `GET /api/admin/analytics` |
| Conversations | `GET /api/admin/conversations`, `GET /api/admin/conversations/:id`, `POST …/takeover`, `…/release`, `…/resolve`, `…/reopen`, `…/read`, `POST …/messages`, `GET /api/admin/events` |
| Knowledge | `GET /api/admin/knowledge`, `POST …/knowledge/faq`, `…/text`, `…/pdf`, `GET/DELETE …/knowledge/:id`, `POST …/knowledge/:id/reindex`, `GET /api/admin/unanswered` |
| Settings | `GET/PUT /api/admin/settings`, `POST /api/admin/settings/domains`, `DELETE …/domains/:id` |
| Widget | `GET /api/widget/config`, `GET /api/widget/history`, `POST /api/widget/messages`, `POST /api/widget/handover`, `GET /api/widget/events` |
| Platform | `POST /api/platform/login`, `GET /api/platform/me`, `stats`, `businesses`, `businesses/:id`, `POST businesses/:id/status`, `GET users`, `POST users`, `POST users/:id/status`, `POST users/:id/password`, `GET audit`, `GET health` |

### Embedding the widget

Copy the snippet from **Widget settings**, or:

```html
<script src="https://your-api.example.com/widget/loader.js"
        data-widget-key="YOUR_WIDGET_KEY" async></script>
```

Add the page's origin (for example `https://shop.example.com`) to the workspace's allowed domains.
Origin checks also accept `*.example.com` wildcards and localhost in development. Cross-business
widget requests are rejected.

## Environment

All settings live in `.env.example` with comments. The essentials:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (pgvector required) |
| `AUTH_SECRET` | Required HMAC secret for bearer tokens |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | OpenAI-compatible chat provider |
| `PUBLIC_API_BASE`, `DASHBOARD_URL` | Public API URL for the install snippet; dashboard URL for `/admin` |
| `SEED_ADMIN_PASSWORD`, `SEED_SUPER_ADMIN_PASSWORD` | Seeded demo credentials |
| `EMBEDDING_*`, `RAG_*`, `CHUNK_*` | Local embeddings, retrieval and chunking |
| `INGESTION_*`, `UPLOAD_MAX_BYTES` | Background ingestion queue and upload limit |
| `WIDGET_*`, `ADMIN_*`, `LOGIN_*`, `REGISTER_*` | Rate limits (failed logins only count toward login limits) |
| `ADMIN_ALLOWED_ORIGINS`, `ALLOW_MISSING_WIDGET_ORIGIN` | Extra CORS origins; dev-only missing-origin tolerance |
| `API_BASE_URL` | Next.js server rewrite target (default `http://127.0.0.1:3000`) |
| `NEXT_PUBLIC_API_BASE` | Optional: call the API directly from the browser instead of proxying |
| `CLOUDINARY_*` | Optional storage for original PDFs |

The Next dashboard proxies `/api/*` to `API_BASE_URL`, so the browser stays same-origin and needs no
CORS configuration. `API_BASE_URL` is read when Next builds its rewrites — set it before `next build`.

## Verification

```bash
npm test                # unit + endpoint tests (retrieval, handover, SSE)
npm run verify:day3     # API + widget end-to-end (82 checks)
npm run test:browser    # Chrome UI smoke test (43 checks)
```

`npm test` runs with Node's built-in test runner and a stubbed in-memory database, so it needs
neither PostgreSQL nor an LLM key. It covers tenant-scoped retrieval and source fitting, visitor
handover (creation, allowlist, ownership, limits), the streaming message endpoint (grounded
answers, fallback/handover, human mode, input limits, error events and retry replay), and the admin
conversation and widget-settings routes (auth, filters, takeover/resolve lifecycle, human replies,
settings validation and domain management).

`verify:day3` covers registration, login, AI answers with citations, fallback/handover, takeover,
human replies, live events, history, idempotent retries, settings/domains, usage and analytics,
tenant isolation, platform admin actions, rate limiting and cleanup. It creates a
`verify-day3@asknovax.test` workspace and leaves it in place for repeat runs.

`test:browser` drives the installed Chrome (set `CHROME_PATH` if needed) through login, overview,
conversation handover and replies, knowledge, settings, analytics, the widget on the demo site, and
the super admin console. It expects the API on `:3000` and the dashboard on `:3001`; set
`WEB_BASE_URL`/`API_BASE_URL` to change that. Restart the API first if earlier test runs consumed its
in-memory rate limits.

## Docker

```bash
cp .env.example .env        # set AUTH_SECRET and LLM_API_KEY
npm run up                  # db + api + dashboard
docker compose run --rm api npm run migrate
docker compose run --rm api npm run seed
```

- Dashboard: <http://localhost:3001>, API: <http://localhost:3000>, database on host port `55432`.
- API environment overrides `DATABASE_URL` to the bundled `db` service; other values come from
  `.env`.
- The dashboard image builds with `API_BASE_URL=http://api:3000`; rebuild if the API hostname
  changes. If you serve the dashboard from a different public origin, also set `PUBLIC_API_BASE`.
- The local embedding model is cached in the `asknovax_models` volume.
- Run migrations/seeding once per fresh database. `docker compose down -v` deletes both volumes.

## Operational notes and limitations

- Live events use an in-process event bus and rate limiter. Running multiple API replicas requires
  Redis (or sticky sessions) for cross-instance delivery and shared limits.
- Ingestion runs in-process; very large PDFs or a restart mid-job can leave a job `failed` after the
  retry limit. Use reindex from the dashboard.
- Tokens are stored in `localStorage`; the dashboard guard is navigation-only and the API is the
  authorization boundary on every request. Use HTTPS in production.
- Cost figures are estimates from provider usage or character counts.
- Embeddings are 384-dimensional (`all-MiniLM-L6-v2`); changing models requires a migration.
- The Next.js app is JavaScript/JSX only; no TypeScript build step is configured.
