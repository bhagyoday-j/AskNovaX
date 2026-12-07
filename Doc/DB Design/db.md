# Database Design

PostgreSQL with the pgvector extension in the same instance.

| Table | Purpose | Key columns |
|---|---|---|
| `businesses` | Registered businesses | `id`, `name`, `status`, `created_at` |
| `users` | Platform and business accounts | `id`, `email`, `password_hash`, `platform_role` |
| `business_members` | User-to-business membership and role | `business_id`, `user_id`, `role` |
| `widget_configs` | Widget appearance and settings | `business_id`, `widget_key`, `appearance`, `greeting`, `handover_enabled` |
| `allowed_domains` | Permitted embedding origins | `business_id`, `domain` |
| `documents` | PDFs, pasted text and FAQs | `business_id`, `type`, `title`, `file_url`, `status`, `error` |
| `document_chunks` | Retrieval units | `business_id`, `document_id`, `content`, `embedding`, `metadata` |
| `ingestion_jobs` | Ingestion work queue | `document_id`, `status`, `attempts`, `error` |
| `conversations` | Visitor conversations and state | `business_id`, `visitor_id`, `status`, `assigned_user_id` |
| `messages` | Visitor, AI and human turns | `conversation_id`, `business_id`, `role`, `content`, `citations`, `tokens`, `latency_ms` |
| `unanswered_questions` | Questions AI could not answer | `business_id`, `conversation_id`, `question`, `created_at` |
| `handover_events` | Human takeover history | `conversation_id`, `business_id`, `actor_user_id`, `event`, `created_at` |
| `usage_logs` | Messages, tokens and estimated cost | `business_id`, `type`, `tokens`, `cost`, `created_at` |
| `platform_audit_logs` | Super admin actions | `actor_user_id`, `business_id`, `action`, `metadata`, `created_at` |

## Rules

- Every tenant-owned table carries `business_id`; queries always filter by it.
- `document_chunks.embedding` uses a fixed vector dimension with an HNSW index.
- `allowed_domains` is unique on `(business_id, domain)`; `widget_configs.widget_key` is unique.
- `conversations.status` is `ai_active`, `waiting_for_human`, `human_active` or `closed`.
- Conversation content is visible only to its owning business; platform access is read-only and audited.
