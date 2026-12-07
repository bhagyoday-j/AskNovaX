ai-support-saas/
│
├── apps/
│   ├── api/                  # Express backend
│   ├── business-dashboard/   # Business admin UI
│   ├── super-admin/          # Platform management UI
│   └── widget/               # Customer chatbot UI
│
├── packages/
│   ├── widget-loader/        # Embeddable JS script
│   ├── database/             # PostgreSQL schema & migrations
│   ├── ai-engine/             # RAG, embeddings, LLM
│   ├── shared-types/          # Shared TypeScript types
│   └── shared-utils/
│
├── workers/
│   └── document-worker/      # PDF extraction & embeddings
│
└── infrastructure/
    ├── docker/
    └── deployment/