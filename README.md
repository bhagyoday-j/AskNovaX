# AskNovaX

AskNovaX is a multi-tenant AI support widget. A business owner adds knowledge (FAQs, pasted text
or PDFs), the API chunks it and stores local embeddings in PostgreSQL with pgvector, and website
visitors get streamed answers grounded only in that business's knowledge, with source citations.

The API serves the widget assets and a demo website; a separate frontend development server is not
needed.

## What is implemented

- Tenant-scoped knowledge base: FAQ, pasted text and PDF ingestion, optional Cloudinary storage.
- PDF text extraction and content validation, with `pending → processing → ready/failed` status.
- Paragraph-aware chunking with overlap and local embeddings
  (`Xenova/all-MiniLM-L6-v2`, 384 dimensions) via `transformers.js` — no embedding API key.
- pgvector cosine retrieval filtered by `business_id` and a configurable relevance threshold.
- Grounded chat prompt, streamed SSE answers, inline `[n]` markers and source citations.
- Unsupported questions return a fixed fallback, are never sent to the LLM when retrieval is
  empty, and are saved in `unanswered_questions` for the business admin.
- Widget: source list, mobile full-screen layout, retry/reconnect, Escape/Tab keyboard handling
  and Shadow DOM style isolation.

The Day 3 admin console and live human handover are not implemented.

## Prerequisites

- Node.js 22 or later (tested with Node.js 22.23.0)
- PostgreSQL 16 with the `vector` extension already available. Any existing instance works; the
  included `docker-compose.yml` and `npm run db:up` are optional.
- An LLM API key (needed for chat replies, not for ingestion)

## 1. Configure the environment

Copy `.env.example` to `.env` if needed, then set at minimum:

```dotenv
DATABASE_URL=postgresql://user:password@localhost:5432/asknovax
AUTH_SECRET=<a long random string>
LLM_API_KEY=<your provider key>
LLM_BASE_URL=https://api.openai.com/v1
LLM_MODEL=gpt-4o-mini
```

`AUTH_SECRET` signs business-admin access tokens and has no default. The other Day 2 settings
(embedding model, retrieval threshold, chunk sizes, upload limit, optional Cloudinary) are listed
in `.env.example`.

## 2. Migrate and seed

```bash
npm install
npm run migrate
npm run seed
```

The migration enables pgvector, creates the Day 1 tables and applies Day 2 changes
(`documents.content/metadata`, `document_chunks.embedding vector(384)`). The seed is idempotent and
creates:

| Business | Widget key | Admin |
|---|---|---|
| AskNovaX Demo Store | `demo-widget-key` | `admin@demo.test` |
| Contoso Bikes | `contoso-widget-key` | `admin@contoso.test` |

Both seeded admins use `SEED_ADMIN_PASSWORD` (default `demo1234`, development only).

## 3. Start the API

```bash
npm start        # or npm run dev
```

On startup the API warms the local embedding model (the first run downloads it to
`.cache/transformers`) and starts the in-process ingestion worker that polls `ingestion_jobs`.

- Demo website: <http://localhost:3000/demo/>
- Widget loader: <http://localhost:3000/widget/loader.js>
- Health check: <http://localhost:3000/api/health>

## Knowledge base admin API

All routes except login require `Authorization: Bearer <token>` and are scoped to the business in
the token. The business id is never read from the request body.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/admin/login` | `{ email, password }` → bearer token |
| GET | `/api/admin/me` | Business, user and knowledge counts |
| GET | `/api/admin/knowledge` | List documents with chunk counts and status |
| POST | `/api/admin/knowledge/faq` | `{ question, answer, title? }` |
| POST | `/api/admin/knowledge/text` | `{ title, content }` |
| POST | `/api/admin/knowledge/pdf` | multipart `file` (PDF), optional `title` |
| GET | `/api/admin/knowledge/:id` | Document, preview and chunk list |
| POST | `/api/admin/knowledge/:id/reindex` | Re-chunk and re-embed an existing document |
| DELETE | `/api/admin/knowledge/:id` | Delete a document and its chunks |
| GET | `/api/admin/unanswered` | Recent unanswered visitor questions |

Example:

```bash
TOKEN=$(curl -s http://localhost:3000/api/admin/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@demo.test","password":"demo1234"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")

curl -s http://localhost:3000/api/admin/knowledge/faq \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"question":"What is your return policy?","answer":"Returns are accepted within 30 days of delivery for unused items."}'

curl -s -X POST http://localhost:3000/api/admin/knowledge/pdf \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@handbook.pdf" -F "title=Customer handbook"
```

Ingestion runs asynchronously; poll `GET /api/admin/knowledge/:id` until `status` is `ready` or
`failed`. A failed job retries up to `INGESTION_MAX_ATTEMPTS` and exposes `error`.

## Answer flow

`POST /api/widget/messages` with `{ widgetKey, message, conversationId?, visitorId? }` returns an
SSE stream:

1. Validate the widget key, origin allowlist and rate limit; load/create the conversation.
2. Embed the question locally and search `document_chunks` for that `business_id` only.
3. If no chunk clears `RAG_MIN_SIMILARITY`, return a fixed fallback, save an unanswered question
   and skip the LLM entirely.
4. Otherwise send a `sources` event, build a delimited knowledge context, and stream `token`
   events from the LLM.
5. If the model replies with the internal `[[NO_ANSWER]]` marker (context did not contain the
   answer), the visitor sees a `noanswer` event with the fallback and the question is recorded.
6. Persist the assistant message with `citations`, tokens and latency, then send `done` with
   `answered: true|false`.

## Optional Cloudinary storage

Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` to store original PDFs.
Uploads use a signed server-side request; credentials are never exposed to the widget. Without
Cloudinary, PDFs are still extracted and indexed, with `file_url` left empty.

## Verify Day 2

Start the API, then run:

```bash
npm run verify:day2
# against another port/host:
VERIFY_BASE_URL=http://localhost:3100 npm run verify:day2
```

The script adds a FAQ, waits for embedding, asks a related question through the widget API, checks
the answer and citation, asks an unrelated question and checks the fallback plus
`unanswered_questions`, then confirms a second business cannot read/delete the first business's
documents or retrieve its knowledge. It cleans up its verification document at the end.

## Stopping the app

Stop the API with `Ctrl+C`. If you used the bundled database container, `npm run db:down` stops it
and `docker compose down -v` also deletes its data.
