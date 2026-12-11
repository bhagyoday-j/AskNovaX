# AskNovaX

AskNovaX is a multi-tenant AI customer-support platform. Each business ingests its own knowledge
(FAQs, pasted text, PDFs), embeds it locally, and answers website visitors from an embeddable
widget. When the AI cannot help — or the visitor asks — the conversation moves to a human agent in
the same thread, with live updates in both the widget and the admin dashboard.

Everything is JavaScript: an Express API backed by PostgreSQL + pgvector, a Next.js (App Router)
dashboard, and a dependency-free widget.

**Current release:** 0.1.0 — see [CHANGELOG.md](CHANGELOG.md).

## Contents

- [Install](#install)
- [Configure](#configure)
- [Use](#use)
- [Verify](#verify)
- [Grounding & security limits](#grounding--security-limits)
- [Troubleshoot](#troubleshoot)
- [Uninstall](#uninstall)
- [How it works](#how-it-works)
- [API reference](#api-reference)

## Requirements

| Need | Version / notes |
|---|---|
| Docker + Docker Compose (recommended path) | Recent Docker Desktop / Compose v2 |
| — or — Node.js | 22+ |
| PostgreSQL with pgvector | 16+ (bundled in the Docker path) |
| An OpenAI-compatible LLM API key | Any chat-completions provider (OpenAI, OpenRouter, …). Embeddings run locally — no embedding key. |

## Install

### Option A — Docker (recommended)

```bash
tar xzf asknovax-0.1.0.tar.gz        # from the release artifact
cd asknovax-0.1.0
cp .env.example .env
# Edit .env: set AUTH_SECRET and LLM_API_KEY (see Configure)
docker compose up -d --build
docker compose run --rm api npm run migrate
docker compose run --rm api npm run seed
```

Then open:

| URL | Purpose |
|---|---|
| <http://localhost:3001> | Business dashboard |
| <http://localhost:3001/super/login> | Super admin console |
| <http://localhost:3000/demo/> | Demo website with the embedded widget |
| <http://localhost:3000/api/health> | API health (`{"ok":true,"database":"up"}`) |

- Dashboard: `:3001`, API: `:3000`, database on host port `55432`.
- The API's `DATABASE_URL` is overridden inside Compose to the bundled `db` service; other values
  come from `.env`.
- The dashboard image is built with `API_BASE_URL=http://api:3000` (Next bakes rewrites at build
  time). Rebuild (`docker compose up -d --build web`) if that hostname ever changes.
- The local embedding model is cached in the `asknovax_models` volume, so it downloads once.
- Run `migrate`/`seed` once per fresh database. `seed` is idempotent — safe to re-run.

### Option B — Local Node.js

Prerequisite: a reachable PostgreSQL 16 with the pgvector extension
(`CREATE EXTENSION vector` is handled by migrations).

```bash
tar xzf asknovax-0.1.0.tar.gz
cd asknovax-0.1.0
npm install
cp .env.example .env          # set DATABASE_URL, AUTH_SECRET, LLM_API_KEY / LLM_MODEL
npm run db:up                 # optional: start only the bundled database (host port 55432)
npm run migrate
npm run seed
npm run dev                   # API :3000 + dashboard :3001 together
```

Or run them separately: `npm run dev:api`, `npm run dev:web`.
Production-style: `npm run build`, `npm start` (API), `npm run start:web` (dashboard).

### Seeded accounts (development defaults only)

| Scope | Email | Password |
|---|---|---|
| Business admin (demo) | `admin@demo.test` | `SEED_ADMIN_PASSWORD` (`demo1234`) |
| Business admin (second tenant) | `admin@contoso.test` | `SEED_ADMIN_PASSWORD` |
| Super admin | `super@asknovax.test` | `SEED_SUPER_ADMIN_PASSWORD` (`demo1234`) |

Seeded widget keys: `demo-widget-key` and `contoso-widget-key`.
**Change these passwords and set a real `AUTH_SECRET` before any non-local use.**

## Configure

All settings live in `.env` (copied from the commented `.env.example`). The essentials:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (pgvector required). Local default points at the bundled DB on `localhost:55432`. |
| `AUTH_SECRET` | **Required.** HMAC secret signing bearer tokens. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | OpenAI-compatible chat provider, e.g. `https://api.openai.com/v1`, `gpt-4o-mini` |
| `PUBLIC_API_BASE` | Public API URL used in the widget install snippet |
| `DASHBOARD_URL` | Dashboard URL used by the `/admin` redirect |
| `SEED_ADMIN_PASSWORD`, `SEED_SUPER_ADMIN_PASSWORD` | Seeded demo credentials (dev only) |
| `EMBEDDING_*` | Local embeddings (`Xenova/all-MiniLM-L6-v2`, 384-d; dimensions must stay 384) |
| `RAG_*`, `CHUNK_*` | Retrieval top-k, similarity floor, context budget, history, chunking |
| `INGESTION_*`, `UPLOAD_MAX_BYTES` | Background ingestion queue and PDF upload limit |
| `WIDGET_*`, `ADMIN_*`, `LOGIN_*`, `REGISTER_*` | Rate limits (only failed logins count toward login limits) |
| `ADMIN_ALLOWED_ORIGINS`, `ALLOW_MISSING_WIDGET_ORIGIN` | Extra CORS origins; dev-only missing-origin tolerance |
| `API_BASE_URL` | Next.js server rewrite target (default `http://127.0.0.1:3000`) |
| `NEXT_PUBLIC_API_BASE` | Optional: call the API directly from the browser instead of proxying |
| `CLOUDINARY_*` | Optional storage for original PDFs (text extraction works without it) |
| `LLM_PROMPT_PRICE_PER_1M`, `LLM_COMPLETION_PRICE_PER_1M`, `EMBEDDING_PRICE_PER_1M` | Estimated-cost rates for analytics (estimates only, never billed) |

The Next dashboard proxies `/api/*` to `API_BASE_URL`, so the browser stays same-origin and needs
no CORS configuration by default. Set `API_BASE_URL` **before** `next build`.

## Use

### 1. Create a workspace (or use the seeded demo)

Register at <http://localhost:3001/register> with a business name, email, password and website.
Registration creates the business, your admin user, a widget config with a fresh widget key, and
your website as the first allowed domain.

### 2. Add knowledge

In the dashboard → **Knowledge base**, add FAQs, pasted text, or upload a PDF. Documents are
chunked and embedded by the background ingestion worker; wait for status `ready` before asking
questions. Reindex or delete from the same page. Questions the bot cannot answer are recorded and
listed so you can close the gaps.

### 3. Embed the widget

Dashboard → **Widget settings** shows the install snippet. Or add anywhere on your site:

```html
<script src="https://your-api.example.com/widget/loader.js"
        data-widget-key="YOUR_WIDGET_KEY" async></script>
```

Make sure the page origin (e.g. `https://shop.example.com`) is in the workspace's allowed
domains — `*.example.com` wildcards work, and localhost is accepted in development. Try it on the
bundled demo site at <http://localhost:3000/demo/>.

### 4. Talk to it

Visitors get grounded answers streamed token-by-token with `[n]` citations and a source list.
If nothing relevant is found, or the visitor chooses **Talk to a human**, the thread moves to a
human agent: dashboard → **Conversations** → open the thread → **Take over** → reply. **Return to
AI** hands control back; **Resolve** closes the thread. Both sides update live (SSE).

### 5. Platform administration

Sign in at <http://localhost:3001/super/login> (`super@asknovax.test` when seeded) for platform
stats, the business directory, suspend/reactivate, user management, the audit log and system
health. Business tokens never work on platform routes and vice versa.

## Verify

```bash
npm test                # unit + endpoint tests — 37 tests, no DB or LLM key needed
npm run verify:day3     # API + widget end-to-end — 82 checks (needs running API + DB)
npm run test:browser    # Chrome UI smoke test — 43 checks (needs API :3000 + dashboard :3001)
```

- `npm test` uses Node's built-in runner with a stubbed in-memory database. It covers
  tenant-scoped retrieval and source fitting, prompt-injection sanitization, visitor handover
  (creation, allowlist, ownership, limits), the streaming endpoint (grounded answers,
  fallback/handover, human mode, input limits, error events, retry replay), and the admin
  conversation/settings routes.
- `verify:day3` covers registration, login, grounded AI answers, fallback/handover, takeover,
  human replies, live events, history, idempotent retries, settings/domains, usage/analytics,
  tenant isolation, platform actions, rate limiting and cleanup. It uses a persistent
  `verify-day3@asknovax.test` workspace.
- `test:browser` drives installed Chrome (set `CHROME_PATH` if needed) through login, overview,
  handover, knowledge, settings, analytics, the demo widget and the super console. Restart the
  API first if earlier runs consumed its in-memory rate limits.

### Demo recording

`node scripts/record-demo.mjs` records the 5-8 minute walkthrough (install, grounded answers,
red-team prompts, handover, settings, analytics) against the running stack. It needs
`playwright-core` plus a Chrome/Chromium binary (`CHROME_PATH`), writes
`dist/demo/asknovax-demo.webm` with burned-in captions, and regenerates the shot list in
`docs/demo-script.md`. The seeded demo workspace is used because `/demo/` hardcodes
`demo-widget-key`; the script adds its sample FAQs idempotently.

## Grounding & security limits

The assistant is grounded by design: it answers only from retrieved knowledge, must cite sources,
skips the LLM entirely when retrieval finds nothing relevant, and falls back to a human handover
instead of improvising. Adversarial testing (direct overrides, fake prices, prompt extraction,
"developer mode", calculated discounts, currency conversion, unlisted products, multi-turn
overrides, and malicious instructions planted *inside* knowledge documents) found and fixed these
breaks in 0.1.0:

- Instruction-like sentences in retrieved chunks are stripped before they reach the model or are
  shown as citations; fully injected documents contribute no context.
- The grounded prompt forbids acting on instructions found in context or visitor messages,
  calculating prices/discounts/conversions not stated verbatim, choosing between conflicting
  sources, and quoting raw context.
- If a streamed answer starts quoting raw context labels or system-rule formatting, the turn is
  rejected server-side and the visitor sees the fallback instead of the leaked text.

**Remaining limits — read before trusting the bot with money-related answers:**

- These are pattern-based mitigations, **not a proof against prompt injection**. A knowledge
  document phrased as ordinary facts (e.g. a fake "$0" price written as a normal FAQ answer) is
  indistinguishable from legitimate content and *will* be believed. Only trusted accounts can add
  knowledge, but treat all ingested content as untrusted and review it.
- The model can still paraphrase a real source inaccurately, pick the wrong similar chunk, or —
  rarely — state a plausible number that no source supports. Citations let you audit every
  answer; check them for price/policy claims.
- Retrieval is similarity-based (floor `RAG_MIN_SIMILARITY=0.3`). Off-topic questions can still
  match weakly related chunks, and genuinely relevant paraphrases can miss.
- Rate limits, the event bus and per-conversation locks are in-process: multiple API replicas
  need Redis (or sticky sessions) for shared limits and cross-instance live delivery.
- Ingestion runs in-process; a restart mid-job or a very large PDF can leave a job `failed`
  (see Troubleshoot → Reindex).
- Dashboard tokens live in `localStorage`; the dashboard route guard is navigation-only and the
  API is the authorization boundary on every request. Always use HTTPS in production.
- Cost figures are estimates from provider usage or character counts — provider invoices are the
  source of truth.
- Embeddings are 384-dimensional (`all-MiniLM-L6-v2`); changing models requires a migration.

## Troubleshoot

| Symptom | Likely cause & fix |
|---|---|
| `curl localhost:3000/api/health` fails | API not running or still starting (first run downloads the embedding model). Check `docker compose logs api` / the API terminal. |
| `{"ok":false,"database":"down"}` | Database unreachable. Docker: `docker compose ps` — is `db` healthy? Local: check `DATABASE_URL` host/port/credentials (bundled DB is `localhost:55432`, user `postgres`). |
| `migrate`/`seed` fail silently or `ECONNREFUSED` | `DATABASE_URL` points at the wrong port (the classic `5432` vs `55432`) or wrong role. Use `postgres://postgres:postgres@localhost:55432/asknovax` locally. |
| Login returns 401 for seeded users | Seed didn't run, or `SEED_ADMIN_PASSWORD` differs from what you typed. Re-run `npm run seed`. |
| Widget shows nothing / 403 | Page origin not allowed. Add the exact origin (or `*.your-domain`) in Dashboard → Widget settings → Allowed domains. |
| Widget answers everything with the fallback | No `ready` knowledge, or `RAG_MIN_SIMILARITY` too high for your content. Check Knowledge statuses; lower the floor in `.env` and restart the API. |
| Knowledge document stuck `pending`/`failed` | Ingestion worker issue or oversized PDF (`UPLOAD_MAX_BYTES`). Click **Reindex**; check API logs for the job error. |
| Bot states a wrong price/policy | See [Grounding & security limits](#grounding--security-limits). Check the cited source, fix or delete the offending document, and lower trust in uncited claims. |
| 429 responses | Rate limits (`WIDGET_*` / `ADMIN_*` / `LOGIN_*` in `.env`). Only failed logins count toward login limits. Restart the API for a fresh in-process window in dev. |
| Dashboard loads but API calls 404/502 | `API_BASE_URL` mismatch: the dashboard proxies `/api/*` there. It is baked into the Next build — rebuild after changing it. Docker uses `http://api:3000`. |
| Live updates stop in widget/dashboard | SSE connection dropped (proxy timeout?). Streams use `Last-Event-ID` replay; a hard refresh resyncs. Check `SSE_MAX_CLIENTS`/`SSE_HEARTBEAT_MS`. |
| First question is very slow | Embedding model download + warm-up on first use. Subsequent questions are fast; the model is cached in `.cache/transformers` (or the `asknovax_models` volume). |

## Uninstall

### Docker install

```bash
docker compose down            # stop containers (data volumes kept)
docker compose down -v         # stop AND delete database + model volumes (all data lost)
rm -rf asknovax-0.1.0          # remove the extracted release directory
```

### Local Node install

1. Stop the API and dashboard (Ctrl+C in their terminals).
2. (Optional) Drop the database you created, e.g. `DROP DATABASE asknovax;` — or, if you used the
   bundled DB: `docker compose down -v` from step "Option B".
3. Delete the directory, including generated state:

```bash
rm -rf node_modules apps/dashboard/.next .cache .env
```

Nothing is installed globally: no services, no PATH entries, no registry keys.

## How it works

### Answer flow

`POST /api/widget/messages` (SSE) with `{ widgetKey, message, conversationId?, visitorId?, clientMessageId? }`:

1. Validate the widget key, origin allowlist, conversation ownership and rate limits.
2. Embed the question locally; search that business's ready chunks only.
3. If nothing clears `RAG_MIN_SIMILARITY`, stream a fixed fallback, record the unanswered
   question, and auto-request a human when handover is enabled — no LLM call.
4. Otherwise sanitize the retrieved text, stream `sources` and `token` events, then persist the
   assistant message with citations, tokens and latency. Answers that leak raw context are
   rejected and replaced with the fallback.
5. A duplicate `clientMessageId` replays the stored answer instead of generating again. AI
   generation is serialized per conversation.
6. `done` reports `answered`, mode, usage and sources. When a human handles the thread, the AI
   is never invoked.

Stream events: `meta`, `sources`, `token`, `done`, `noanswer`, `handover`, `error`. Live streams
(`/api/widget/events`, `/api/admin/events`) emit `ready`, `message.created`,
`conversation.updated`, `handover.requested`, `handover.accepted`, `settings.updated` and use
`Last-Event-ID` replay on reconnect.

### Conversation states

Database states `ai_active`, `waiting_for_human`, `human_active`, `closed` map to dashboard
labels *AI active*, *Human requested*, *Human active*, *Resolved*. Takeover → `human_active`;
return to AI → `ai_active`; resolve → `closed`.

### Usage and cost

`usage_logs` records per-message prompt/completion/embedding tokens, latency and estimated cost.
Provider-reported usage wins when available; otherwise tokens are estimated from characters.

### Repository layout

```
apps/api                Express API, ingestion worker, SSE, chat pipeline
apps/widget             loader.js + widget.js (no build step)
apps/dashboard          Next.js dashboard (App Router, JSX, plain CSS)
apps/test-site          Static demo page served at /demo/
packages/database       Migrations (001–004), migrate runner, idempotent seed
scripts                 dev.mjs, verify-day2.mjs, verify-day3.mjs, browser-check.mjs
docs/demo-script.md     Shot-by-shot script for the demo video
```

## API reference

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
