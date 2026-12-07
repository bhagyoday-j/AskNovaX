Responsibility of each component


A. Business Website + Chat Widget
- Business adds one JavaScript script to its website.
- Widget loads the chatbot using its unique widget ID.
- Visitors ask questions and receive streaming AI answers.
- Visitors can request a human support agent.


B. Business Admin Dashboard

Each business manages only its own data.
- Upload PDFs, documents, FAQs and website information.
- Customize chatbot name, colors and greeting.
- View and search customer conversations.
- Take over conversations when AI cannot answer.
- Track usage and unanswered questions.
- Configure allowed website domains.


C. Platform Super Admin Dashboard

This is your private control panel for managing the complete SaaS platform.
- View total registered businesses.
- View active and inactive businesses.
- View total users, messages and conversations.
- Monitor LLM usage and estimated costs.
- Manage business accounts.
- Suspend or activate businesses.
- Monitor system health and errors.
- Manage platform-wide settings.


D. Backend

The central processing layer.
- Authentication and role-based access.
- Tenant/business isolation.
- Chat and conversation management.
- Document processing and RAG.
- LLM integration and streaming.
- Human handover.
- Analytics and platform administration.


E. PostgreSQL + pgvector

One database can store both traditional relational data and vector embeddings.
- PostgreSQL: businesses, users, documents, conversations, messages, settings and usage.
- pgvector: document chunk embeddings for semantic search.
- Use a business_id (tenant ID) to isolate each business's data.


F. Cloudinary
- Stores uploaded PDFs, images and other supported files.
- Stores file URLs and metadata in PostgreSQL.
- Backend controls upload and access permissions.


G. LLM + Embedding Model
- Embedding model converts document chunks and customer questions into vectors.
- pgvector retrieves relevant business knowledge.
- LLM generates answers using retrieved context.
- Backend streams the answer to the visitor.