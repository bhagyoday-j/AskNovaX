# System Structure

Monorepo layout. Deployable apps are separated from shared libraries and the background worker.

```text
asknovax/
├── apps/
│   ├── api/                  # Express API: widget + admin + platform routes
│   ├── business-dashboard/   # Next.js business admin UI
│   ├── super-admin/          # Next.js platform UI
│   └── widget/               # React chat widget (Shadow DOM)
│
├── packages/
│   ├── widget-loader/        # Embeddable loader script
│   ├── database/             # Schema, migrations, tenant-scoped repositories
│   ├── ai-engine/            # RAG, prompts, embeddings, LLM adapter
│   ├── shared/               # Shared constants, Zod schemas, JSDoc types
│   └── shared-utils/         # Logging, errors, formatting helpers
│
├── workers/
│   └── document-worker/      # Ingestion jobs: extract, chunk, embed
│
└── infrastructure/
    ├── docker/               # Dockerfiles and compose for local development
    └── deployment/           # Hosting, environment and CI configuration
```

## Boundaries

- Dashboards and the widget call the HTTP API; they never connect to PostgreSQL or Cloudinary
  directly. The API is the single place where tenancy and permissions are enforced.
- `packages/database` owns all SQL and always requires a `business_id` for tenant-owned tables.
- `packages/ai-engine` is side-effect free: it builds prompts, calls the embedding/LLM providers
  and parses results. Persistence lives in the API or worker.
- `workers/document-worker` is the only process that performs bulk ingestion; the API only
  enqueues jobs.
- `packages/shared` holds cross-app contracts; no app imports another app's source.
