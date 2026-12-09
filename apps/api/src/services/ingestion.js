import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { chunkText, normalizeText } from './chunking.js';
import { embedTexts } from './embeddings.js';

const MIN_TEXT_LENGTH = 20;

function errorMessage(error) {
  return String(error?.message || 'Ingestion failed.').slice(0, 500);
}

async function claimJob() {
  const { rows } = await query(
    `UPDATE ingestion_jobs
        SET status = 'processing',
            attempts = attempts + 1,
            updated_at = now()
      WHERE id = (
        SELECT id
          FROM ingestion_jobs
         WHERE status = 'queued'
         ORDER BY created_at
         FOR UPDATE SKIP LOCKED
         LIMIT 1
      )
      RETURNING id, document_id, attempts`
  );
  return rows[0] || null;
}

async function processDocument(documentId) {
  const { rows } = await query(
    `SELECT id, business_id, type, title, content, metadata
       FROM documents
      WHERE id = $1`,
    [documentId]
  );
  const document = rows[0];
  if (!document) {
    throw new Error('Document no longer exists.');
  }

  const text = normalizeText(document.content);
  if (text.length < MIN_TEXT_LENGTH) {
    throw new Error('Document does not contain enough extractable text.');
  }

  await query(
    `UPDATE documents SET status = 'processing', error = NULL, updated_at = now() WHERE id = $1`,
    [documentId]
  );

  const chunks = chunkText(text, config.chunking);
  if (chunks.length === 0) {
    throw new Error('Document could not be split into usable chunks.');
  }

  const embeddings = await embedTexts(chunks);

  await withTransaction(async (client) => {
    await client.query(
      `DELETE FROM document_chunks WHERE document_id = $1 AND business_id = $2`,
      [documentId, document.business_id]
    );

    for (let index = 0; index < chunks.length; index += 1) {
      const metadata = {
        index,
        title: document.title,
        documentType: document.type,
      };
      if (document.metadata?.question) {
        metadata.question = document.metadata.question;
      }

      await client.query(
        `INSERT INTO document_chunks (business_id, document_id, content, embedding, metadata)
         VALUES ($1, $2, $3, $4::vector, $5)`,
        [
          document.business_id,
          documentId,
          chunks[index],
          JSON.stringify(embeddings[index]),
          JSON.stringify(metadata),
        ]
      );
    }

    await client.query(
      `UPDATE documents
          SET status = 'ready', error = NULL, updated_at = now()
        WHERE id = $1 AND business_id = $2`,
      [documentId, document.business_id]
    );
  });

  return { chunks: chunks.length, businessId: document.business_id };
}

async function failJob(job, error) {
  const message = errorMessage(error);
  const canRetry = job.attempts < config.ingestion.maxAttempts;

  if (canRetry) {
    await query(
      `UPDATE ingestion_jobs
          SET status = 'queued', error = $2, updated_at = now()
        WHERE id = $1`,
      [job.id, message]
    );
    await query(
      `UPDATE documents
          SET status = 'pending', error = $2, updated_at = now()
        WHERE id = $1`,
      [job.document_id, message]
    );
  } else {
    await query(
      `UPDATE ingestion_jobs
          SET status = 'failed', error = $2, updated_at = now()
        WHERE id = $1`,
      [job.id, message]
    );
    await query(
      `UPDATE documents
          SET status = 'failed', error = $2, updated_at = now()
        WHERE id = $1`,
      [job.document_id, message]
    );
  }

  console.error(
    `[ingestion] document ${job.document_id} attempt ${job.attempts} failed: ${message}`
  );
}

async function runJob(job) {
  try {
    const result = await processDocument(job.document_id);
    await query(
      `UPDATE ingestion_jobs
          SET status = 'done', error = NULL, updated_at = now()
        WHERE id = $1`,
      [job.id]
    );
    console.log(
      `[ingestion] document ${job.document_id} ready (${result.chunks} chunks, business ${result.businessId})`
    );
  } catch (error) {
    await failJob(job, error);
  }
}

let busy = false;
let timer = null;

async function tick() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      const job = await claimJob();
      if (!job) break;
      await runJob(job);
    }
  } catch (error) {
    console.error('[ingestion] worker error:', error.message);
  } finally {
    busy = false;
  }
}

/**
 * Starts the in-process ingestion worker. The API and worker share one process
 * at this scale; the job table keeps the work durable and resumable.
 */
export async function startIngestionWorker() {
  if (timer) return;

  // A single API instance means jobs left "processing" by a restart are safe to requeue.
  await query(
    `UPDATE ingestion_jobs SET status = 'queued', updated_at = now() WHERE status = 'processing'`
  );

  timer = setInterval(() => {
    tick();
  }, config.ingestion.pollMs);
  timer.unref();

  console.log('[ingestion] worker started');
  tick();
}
