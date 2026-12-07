# Technology Stack

The project is written in **JavaScript** throughout (no TypeScript) with JSDoc typedefs for
shared shapes.

| Layer | Technology | Notes |
|---|---|---|
| Business dashboard | Next.js + JavaScript | Tenant-scoped admin UI |
| Super admin dashboard | Next.js + JavaScript | Platform control plane |
| Chat widget | React + JavaScript | Rendered in a Shadow DOM |
| Widget loader | Vanilla JavaScript | Single embed script, CDN-cached |
| Backend API | Node.js + Express.js | Widget API and admin API in one service |
| Database | PostgreSQL | Managed instance in production |
| Vector search | pgvector | Extension in the same PostgreSQL instance, HNSW index |
| File storage | Cloudinary | Originals only; access proxied by the backend |
| LLM | Provider-agnostic adapter (OpenAI, Gemini, OpenRouter, Grok) | Model selected by env config |
| Embeddings | OpenAI-compatible model, hosted or self-hosted | Vectors stored locally; dimension fixed in the schema |
| RAG framework | LangChain; LangGraph for multi-step flows | Retrieval → prompt → answer pipeline |
| Streaming | SSE over `fetch` (POST) | Tokens, sources and handover events |
| Authentication | JWT access + rotating refresh token in HttpOnly cookies | bcrypt password hashing; roles `super_admin`, `business_admin` |
| Validation | Zod | Request bodies, env config, uploads |
| Rate limiting | express-rate-limit | In-memory; shared store when scaled |
| Background jobs | PostgreSQL `ingestion_jobs` table + worker process | Retries and failure states |
| Document processing | PDF text extraction + recursive chunking with overlap | Runs in the worker, never in the request path |
| Observability | Structured logs (`pino`) + error tracking | Health endpoint for the super admin |
| Deployment | Docker + cloud hosting with managed PostgreSQL | Widget assets on a CDN |

## Constraints

- Never expose LLM, database or Cloudinary credentials to the browser or widget.
- Embedding dimension is fixed in the migration; changing providers requires re-embedding.
- The worker and API share `packages/database` and `packages/ai-engine`; only the API answers
  HTTP requests.
