# AskNovaX — High-Level Design

AskNovaX is a multi-tenant SaaS that embeds an AI customer support chatbot into business
websites. Each business owns its knowledge base, widget, conversations and users; the platform
operator manages all tenants.

**In scope:** embeddable widget, grounded RAG answers with citations, human handover, business
dashboard, platform super admin, tenant isolation and security.
**Out of scope:** voice chat, in-chat payments, tenant billing.

## 1. Architecture Overview

Five runnable parts, one database, two external services:

| Part | Runtime | Responsibility |
|---|---|---|
| Backend API | Node.js + Express | Public widget API and authenticated admin API; all business logic |
| Business dashboard | Next.js | Knowledge, conversations, widget settings, usage |
| Super admin dashboard | Next.js | Tenants, platform activity, costs, health |
| Widget + loader | React + vanilla JS, served from CDN | One-line embed, isolated UI, streaming chat |
| Document worker | Node.js | Asynchronous extraction, chunking and embedding |

PostgreSQL with the **pgvector extension in the same instance** is the single source of truth.
Cloudinary stores original files. LLM and embedding calls use a provider-agnostic API (hosted or a
self-hosted OpenAI-compatible endpoint), while all vectors stay local in pgvector.

The diagram is maintained in `hld.mmd` and exported to `HLD.png`.

## 2. Component Responsibilities

### 2.1 Widget loader and chat widget
- Loader is a small script served with long-lived cache headers; it reads `data-widget-key` and
  injects the widget bundle.
- Widget renders inside a **Shadow DOM** so host-page CSS cannot leak in or out; it is responsive
  and keyboard/screen-reader accessible.
- On load it calls `GET /api/widget/config` for branding, greeting, suggested questions and
  handover availability. Only public data is returned.
- Questions are sent as `POST /api/widget/messages`; the response is an SSE stream read with
  `fetch`, because `EventSource` cannot send a request body. The widget shows a retry action when
  the stream drops and keeps the conversation ID for continuity.
- The widget has no user login and never receives secrets, prompts, file URLs or other tenant data.

### 2.2 Business dashboard
Scoped to the signed-in user's business: upload PDFs/text/FAQs, see ingestion status, edit widget
appearance and greeting, manage allowed domains, browse and search conversations, claim and reply
to handovers, and view usage plus unanswered questions.

### 2.3 Platform super admin dashboard
Cross-tenant, read-mostly control plane: list/search/suspend businesses, view users, messages,
tokens, estimated LLM cost, ingestion and error health, and platform-wide settings. Every
mutating action is written to an audit log.

### 2.4 Backend services
| Service | Responsibility |
|---|---|
| Auth & RBAC | Login, token issue/refresh, roles `super_admin` and `business_admin` |
| Tenant & widget config | Business lifecycle, widget key, branding, domain allowlist, suspension |
| Knowledge base | Source/documents CRUD, upload validation, ingestion job creation |
| RAG retrieval | LangChain pipeline: tenant-filtered vector search, relevance threshold, citations |
| Chat orchestration | Conversation state, prompt building, answer streaming, usage recording |
| Human handover | Queue, claim, reply, resume/close, realtime notification |
| Realtime gateway | SSE delivery to widget and dashboard streams |
| Usage & analytics | Message, token, cost and unanswered-question aggregates |
| Platform admin | Cross-tenant queries, suspension, audit and health reporting |

### 2.5 Ingestion pipeline
The API validates an upload, stores it, writes a `processing` document row and enqueues a job.
A separate worker process polls the `ingestion_jobs` table (PostgreSQL-backed queue, no Redis
required at current scale), downloads the file, extracts text, chunks it with overlap, embeds in
batches, and writes chunks plus vectors. Jobs are retried a bounded number of times and end in
`ready` or `failed` with an error message shown in the dashboard.

## 3. Data Model

The full schema lives in `Doc/DB Design/db.md` (ER diagram: `db.mmd`). Ownership by area:

| Area | Tables |
|---|---|
| Tenant & access | `businesses`, `users`, `business_members`, `widget_configs`, `allowed_domains` |
| Knowledge | `documents`, `document_chunks` (embedding vector), `ingestion_jobs` |
| Conversations | `conversations`, `messages`, `unanswered_questions`, `handover_events` |
| Platform | `usage_logs`, `platform_audit_logs` |

Rules: every tenant-owned row carries `business_id` and there is no cross-tenant access path;
`messages.citations` stores the source document/chunk references shown to the visitor;
conversation status is `ai_active`, `waiting_for_human`, `human_active` or `closed`.

## 4. Key Data Flows

1. **Widget bootstrap:** loader → `GET /api/widget/config` (key + `Origin` check) → branding and
   feature flags.
2. **Answer:** widget → API (key, `Origin`, rate limit) → load conversation → embed question →
   top-k vector search filtered by `business_id` → relevance threshold → prompt (system rules +
   delimited context) → LLM stream → SSE tokens then citations → persist messages, tokens,
   latency and sources.
3. **No grounded answer:** below threshold, the API returns a fixed "I don't have that
   information" message with a human-support option and records the question in
   `unanswered_questions`; it does not let the model guess.
4. **Ingestion:** upload → Cloudinary + `processing` row → job → worker → chunks/vectors →
   `ready`.
5. **Handover:** visitor request → `waiting_for_human`, AI paused → SSE event to admins →
   claim → `human_active` → replies stream to the widget → close → `ai_active` or `closed`.

## 5. Security and Tenancy

- **Dashboard auth:** short-lived JWT access token plus rotating refresh token in `HttpOnly`,
  `Secure`, `SameSite=Lax` cookies. Passwords hashed with bcrypt. No token in `localStorage`.
- **Widget identity:** the public widget key is not a secret. It only exposes that widget's public
  config; every request is also checked against the business's allowed domains (exact origin
  match), rate limits and tenant status.
- **Tenant isolation:** `business_id` is derived from the session (dashboard) or the widget key
  (public), never accepted from the request body. Every query and every vector search includes
  it; row-level security is optional defense in depth.
- **Prompt injection:** document text and visitor input are untrusted data. They are delimited
  and labelled as data in the prompt, instructions inside them are ignored, the system prompt is
  never revealed, the model has no tools or side effects, and output is rendered as text with a
  length cap.
- **Abuse limits:** request-size caps, message length, per-IP and per-business rate limits,
  per-conversation message caps; suspended businesses are rejected at the API edge.
- **Secrets:** provider keys, database URL and Cloudinary credentials live in environment
  variables on the server only; Cloudinary access is proxied through the backend, never exposed
  to the browser or widget.
- **Privacy:** conversations are visible only to their business; retention and deletion are
  per-business settings.

## 6. Key Decisions

| Decision | Rationale |
|---|---|
| SSE over WebSocket | One-way token streaming and notifications; simpler than bidirectional sockets |
| PostgreSQL job table instead of Redis/BullMQ | No extra infrastructure at current scale; revisit for high ingestion volume |
| Single Express API for widget and admin | One enforcement point for tenancy and rate limits; split later only if load requires it |
| pgvector in the primary database | Transactional consistency with document metadata; no second datastore |
| Shadow DOM instead of an iframe | CSS isolation without cross-origin messaging overhead |
| JavaScript with JSDoc types | Project convention; keeps one language across API, dashboards and widget |

Scaling note: SSE fan-out and rate-limit counters are in-process for a single API instance. If the
API is horizontally scaled, move them to Redis pub/sub and a shared store.
