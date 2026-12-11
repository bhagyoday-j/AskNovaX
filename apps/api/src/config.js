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

function boolean(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function list(value) {
  return String(value || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

const env = process.env.NODE_ENV || 'development';

export const config = {
  rootDir,
  env,
  isDev: env !== 'production',
  port: number(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  trustProxy: boolean(process.env.TRUST_PROXY, false),
  databaseUrl: process.env.DATABASE_URL,
  publicApiBase: (process.env.PUBLIC_API_BASE || '').replace(/\/+$/, ''),
  // Where the Next.js dashboard runs. Used only for the /admin convenience redirect.
  dashboardUrl: (process.env.DASHBOARD_URL || '').replace(/\/+$/, ''),
  llm: {
    baseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    apiKey: process.env.LLM_API_KEY || '',
    model: process.env.LLM_MODEL || 'gpt-4o-mini',
    timeoutMs: number(process.env.LLM_TIMEOUT_MS, 60000),
    // Reasoning models spend part of the budget on hidden reasoning; cap the
    // output high enough that the visible answer is never starved to nothing.
    maxTokens: number(process.env.LLM_MAX_TOKENS, 1024),
    // Ask OpenAI-compatible providers for token usage on the final stream chunk.
    requestUsage: boolean(process.env.LLM_REQUEST_USAGE, true),
  },
  rateLimit: {
    max: number(process.env.WIDGET_API_RATE_LIMIT, 20),
    windowMs: number(process.env.WIDGET_RATE_WINDOW_MS, 60000),
    handoverMax: number(process.env.WIDGET_HANDOVER_RATE_LIMIT, 6),
    adminMax: number(process.env.ADMIN_API_RATE_LIMIT, 300),
    adminWindowMs: number(process.env.ADMIN_RATE_WINDOW_MS, 60000),
    registerMax: number(process.env.REGISTER_RATE_LIMIT, 5),
    registerWindowMs: number(process.env.REGISTER_RATE_WINDOW_MS, 15 * 60 * 1000),
    loginMax: number(process.env.LOGIN_RATE_LIMIT, 10),
    loginWindowMs: number(process.env.LOGIN_RATE_WINDOW_MS, 15 * 60 * 1000),
  },
  auth: {
    // Signs short-lived access tokens. Required; no default secret.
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
    historyMessages: number(process.env.RAG_HISTORY_MESSAGES, 20),
  },
  chunking: {
    size: number(process.env.CHUNK_SIZE, 900),
    overlap: number(process.env.CHUNK_OVERLAP, 150),
  },
  ingestion: {
    pollMs: number(process.env.INGESTION_POLL_MS, 2000),
    maxAttempts: number(process.env.INGESTION_MAX_ATTEMPTS, 3),
    jobTimeoutMs: number(process.env.INGESTION_JOB_TIMEOUT_MS, 180000),
  },
  uploads: {
    maxBytes: number(process.env.UPLOAD_MAX_BYTES, 10 * 1024 * 1024),
  },
  // Estimated spend only. Provider invoices remain the source of truth.
  usage: {
    currency: process.env.USAGE_CURRENCY || 'USD',
    promptPricePer1M: number(process.env.LLM_PROMPT_PRICE_PER_1M, 0.15),
    completionPricePer1M: number(process.env.LLM_COMPLETION_PRICE_PER_1M, 0.6),
    embeddingPricePer1M: number(process.env.EMBEDDING_PRICE_PER_1M, 0),
  },
  security: {
    // Extra browser origins allowed to call the admin API (same-origin dashboard needs none).
    adminOrigins: list(process.env.ADMIN_ALLOWED_ORIGINS),
    maxBodyBytes: process.env.MAX_BODY_BYTES || '1mb',
    // Dev mode allows widget calls without an Origin header (curl and local file pages).
    allowMissingWidgetOrigin: boolean(process.env.ALLOW_MISSING_WIDGET_ORIGIN, env !== 'production'),
    sseMaxClients: number(process.env.SSE_MAX_CLIENTS, 500),
    sseHeartbeatMs: number(process.env.SSE_HEARTBEAT_MS, 25000),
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

if (config.auth.secret.length < 16) {
  throw new Error('AUTH_SECRET must be at least 16 characters long.');
}

if (config.embeddings.dimensions !== 384) {
  throw new Error(
    'EMBEDDING_DIMENSIONS must match the pgvector column (384). Run a migration before changing models.'
  );
}
