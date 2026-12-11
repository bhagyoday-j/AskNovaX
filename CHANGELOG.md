# Changelog

All notable changes to AskNovaX are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] — 2026-12-11

First packaged release: the complete multi-tenant support platform with the hardening and
release-prep pass applied.

### Added

- **AI support widget** — dependency-free, Shadow-DOM-isolated embed (`loader.js` + `widget.js`)
  with streaming grounded answers, inline `[n]` citations and a source list, launcher position
  and colours per workspace, history restore, unread badge, and live agent replies/status banners
  over SSE (`Last-Event-ID` replay on reconnect).
- **Local retrieval (RAG)** — `Xenova/all-MiniLM-L6-v2` embeddings (384-d, no embedding API key),
  tenant-scoped pgvector search, source grouping/fitting to a context budget, fixed fallback plus
  `unanswered_questions` recording when nothing relevant is found (LLM skipped entirely).
- **Knowledge ingestion** — FAQs, pasted text and PDF upload with background chunking/embedding
  jobs, document statuses, reindex and delete.
- **Human handover** — automatic handover when the knowledge base cannot answer (configurable per
  workspace) and an explicit "Talk to a human" action; the AI is never invoked while a human
  handles a thread, and control can be returned to the AI with full history retained.
- **Business dashboard** — sign-in and self-service registration/onboarding; overview stats;
  conversation inbox (search, filters, pagination, transcript, takeover/release/resolve/reopen,
  unread counts, live updates); widget settings (name, greeting, colour, position, allowed
  domains, install snippet, widget key); usage & analytics (messages, AI/human split, tokens,
  estimated cost, daily/model/document breakdowns).
- **Platform super-admin console** — platform-wide stats and estimated costs, business directory
  and detail, suspend/reactivate, user management (create, status, password reset), audit log,
  system health.
- **Security** — multi-tenancy enforced in every query (separate business/platform token scopes),
  HMAC-signed bearer tokens, scrypt password hashing, per-area rate limits, origin allowlists for
  widget keys, security headers/CORS, input size limits, idempotent customer messages
  (`client_message_id`), serialized AI generation per conversation, and structured request logs.
- **Docker deployment** — `docker-compose.yml` (db + api + web) with healthchecks, migration and
  seed commands, and a persistent embedding-model volume.
- **Tests & verification** — 37 unit/endpoint tests (`npm test`, stubbed DB, no key required)
  covering retrieval, handover, the streaming endpoint and admin conversation/settings routes;
  `verify:day2`/`verify:day3` end-to-end suites (82 checks) and a Chrome browser smoke test
  (43 checks).

### Changed (release hardening)

- **Prompt-injection resistance:** instruction-like sentences in retrieved knowledge are stripped
  before reaching the model or being shown as citations, and fully injected documents contribute
  no context (`apps/api/src/utils/grounding.js`).
- The grounded prompt now explicitly forbids acting on instructions found in context or visitor
  messages, calculating prices/discounts/conversions not stated verbatim, choosing between
  conflicting sources, and quoting raw context.
- Answers that leak raw context labels or system-rule formatting are rejected server-side and
  replaced with the fallback; the widget replaces any already-streamed text of a rejected turn.
- `verify:day3` creates a demo conversation when the demo tenant has none, so cross-tenant
  isolation checks run on fresh databases.
- README rewritten as a full install → configure → use → troubleshoot → uninstall guide, with a
  documented "Grounding & security limits" section.
- Added `scripts/record-demo.mjs`, which records the demo walkthrough against the running stack
  and regenerates the shot list in `docs/demo-script.md`. The release archive now ships
  `docs/`, `Dockerfile.dev` and `docker-compose.dev.yml`.

### Known limitations

- Pattern-based injection mitigations are not a proof against prompt injection: malicious content
  phrased as ordinary facts (e.g. a fake price as a normal FAQ) will be believed. Only trusted
  accounts can add knowledge; audit citations for price/policy claims.
- The model can still mis-paraphrase a source or rarely state an unsupported number; check the
  cited sources.
- Live events, rate limits and per-conversation locks are in-process — multiple API replicas
  require Redis or sticky sessions.
- Ingestion runs in-process; an interrupted job can end `failed` (recover with Reindex).
- Dashboard tokens are stored in `localStorage`; use HTTPS in production.
- Cost figures are estimates, never billing. Changing the embedding model requires a migration.
