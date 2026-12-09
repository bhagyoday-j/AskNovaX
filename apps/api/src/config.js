import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(rootDir, '.env') });

function number(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const config = {
  rootDir,
  env: process.env.NODE_ENV || 'development',
  isDev: (process.env.NODE_ENV || 'development') !== 'production',
  port: number(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL,
  llm: {
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    apiKey: process.env.LLM_API_KEY || '',
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
    timeoutMs: number(process.env.LLM_TIMEOUT_MS, 60000),
  },
  rateLimit: {
    max: number(process.env.WIDGET_API_RATE_LIMIT, 20),
    windowMs: number(process.env.WIDGET_RATE_WINDOW_MS, 60000),
  },
  auth: {
    // Signs short-lived business admin access tokens. Required; no default secret.
    secret: process.env.AUTH_SECRET || '',
    tokenTtlMs: number(process.env.AUTH_TOKEN_TTL_MS, 12 * 60 * 60 * 1000),
  },
  embeddings: {
    // Runs locally through transformers.js; no embedding API key is needed.
    model: process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2',
    dimensions: number(process.env.EMBEDDING_DIMENSIONS, 384),
    cacheDir: process.env.EMBEDDING_CACHE_DIR
      ? path.resolve(rootDir, process.env.EMBEDDING_CACHE_DIR)
      : path.join(rootDir, '.cache/transformers'),
    batchSize: number(process.env.EMBEDDING_BATCH_SIZE, 16),
  },
  rag: {
    topK: number(process.env.RAG_TOP_K, 5),
    minSimilarity: number(process.env.RAG_MIN_SIMILARITY, 0.3),
    maxContextChars: number(process.env.RAG_MAX_CONTEXT_CHARS, 8000),
  },
  chunking: {
    size: number(process.env.CHUNK_SIZE, 900),
    overlap: number(process.env.CHUNK_OVERLAP, 150),
  },
  ingestion: {
    pollMs: number(process.env.INGESTION_POLL_MS, 2000),
    maxAttempts: number(process.env.INGESTION_MAX_ATTEMPTS, 3),
  },
  uploads: {
    maxBytes: number(process.env.UPLOAD_MAX_BYTES, 10 * 1024 * 1024),
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
    folder: process.env.CLOUDINARY_FOLDER || 'asknovax/knowledge',
  },
};

if (!config.databaseUrl) {
  throw new Error('DATABASE_URL is required. Copy .env.example to .env and set it.');
}

if (!config.auth.secret) {
  throw new Error('AUTH_SECRET is required. Add a long random value to .env (see .env.example).');
}

if (config.embeddings.dimensions !== 384) {
  throw new Error(
    'EMBEDDING_DIMENSIONS must match the pgvector column (384). Run a migration before changing models.'
  );
}
