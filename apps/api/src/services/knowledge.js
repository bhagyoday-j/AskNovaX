import { createHash } from 'node:crypto';
import { query, withTransaction } from '../db.js';
import { conflict } from '../utils/httpError.js';

const DOCUMENT_COLUMNS = `
  id, business_id, type, title, file_url, status, error, metadata, created_at, updated_at
`;

function contentHash(type, content) {
  return createHash('sha256').update(`${type}:${content}`).digest('hex');
}

export async function createKnowledgeDocument({
  businessId,
  type,
  title,
  content,
  fileUrl = null,
  metadata = {},
}) {
  const hash = contentHash(type, content);
  const duplicate = await query(
    `SELECT id, title FROM documents
      WHERE business_id = $1 AND metadata->>'contentHash' = $2
      LIMIT 1`,
    [businessId, hash]
  );
  if (duplicate.rows[0]) {
    throw conflict(
      `This content already exists as "${duplicate.rows[0].title}". Delete the existing document or change the content before adding it again.`,
      'DUPLICATE_DOCUMENT'
    );
  }

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO documents (business_id, type, title, file_url, content, metadata, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       RETURNING ${DOCUMENT_COLUMNS}`,
      [
        businessId,
        type,
        title,
        fileUrl,
        content,
        JSON.stringify({ ...metadata, contentHash: hash }),
      ]
    );

    await client.query(`INSERT INTO ingestion_jobs (document_id) VALUES ($1)`, [rows[0].id]);
    return rows[0];
  });
}

export async function listKnowledgeDocuments(businessId) {
  const { rows } = await query(
    `SELECT d.id, d.type, d.title, d.file_url, d.status, d.error, d.metadata,
            d.created_at, d.updated_at,
            COALESCE(count(c.id), 0)::int AS chunk_count,
            (SELECT j.status FROM ingestion_jobs j
              WHERE j.document_id = d.id
              ORDER BY j.created_at DESC LIMIT 1) AS job_status,
            (SELECT j.error FROM ingestion_jobs j
              WHERE j.document_id = d.id
              ORDER BY j.created_at DESC LIMIT 1) AS job_error
       FROM documents d
       LEFT JOIN document_chunks c ON c.document_id = d.id
      WHERE d.business_id = $1
      GROUP BY d.id
      ORDER BY d.created_at DESC
      LIMIT 500`,
    [businessId]
  );
  return rows;
}

export async function getKnowledgeDocument(businessId, documentId) {
  const { rows } = await query(
    `SELECT ${DOCUMENT_COLUMNS},
            length(content) AS content_length,
            left(content, 5000) AS content_preview
       FROM documents
      WHERE id = $1 AND business_id = $2`,
    [documentId, businessId]
  );
  if (!rows[0]) return null;

  const chunks = await query(
    `SELECT id, content, metadata, created_at
       FROM document_chunks
      WHERE document_id = $1 AND business_id = $2
      ORDER BY created_at
      LIMIT 20`,
    [documentId, businessId]
  );

  return { ...rows[0], chunks: chunks.rows };
}

export async function deleteKnowledgeDocument(businessId, documentId) {
  const { rowCount } = await query(
    `DELETE FROM documents WHERE id = $1 AND business_id = $2`,
    [documentId, businessId]
  );
  return rowCount > 0;
}

export async function requeueKnowledgeDocument(businessId, documentId) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE documents
          SET status = 'pending', error = NULL, updated_at = now()
        WHERE id = $1 AND business_id = $2
        RETURNING ${DOCUMENT_COLUMNS}`,
      [documentId, businessId]
    );
    if (!rows[0]) return null;

    await client.query(
      `UPDATE ingestion_jobs SET status = 'done', updated_at = now()
        WHERE document_id = $1 AND status IN ('queued', 'processing')`,
      [documentId]
    );
    await client.query(`INSERT INTO ingestion_jobs (document_id) VALUES ($1)`, [documentId]);
    return rows[0];
  });
}

export async function countUnansweredQuestions(businessId) {
  const { rows } = await query(
    `SELECT count(*)::int AS count FROM unanswered_questions WHERE business_id = $1`,
    [businessId]
  );
  return rows[0]?.count || 0;
}
