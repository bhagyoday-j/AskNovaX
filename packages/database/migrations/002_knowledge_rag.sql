-- Day 2: knowledge ingestion and RAG.

-- Store the extracted/normalized source text so documents can be re-indexed and previewed.
ALTER TABLE documents ADD COLUMN content text;
ALTER TABLE documents ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- The local embedding model (Xenova/all-MiniLM-L6-v2) produces 384-dimensional vectors.
-- The table is empty at this point in the project, so replacing the column is safe.
DROP INDEX IF EXISTS document_chunks_embedding_idx;
ALTER TABLE document_chunks DROP COLUMN embedding;
ALTER TABLE document_chunks ADD COLUMN embedding vector(384);
CREATE INDEX document_chunks_embedding_idx
  ON document_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX document_chunks_document_idx ON document_chunks (document_id);
