import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { pool, query } from './db.js';
import { adminCors, contentSecurityPolicy, securityHeaders, widgetCors } from './middleware/security.js';
import adminRouter from './routes/admin.js';
import authRouter from './routes/auth.js';
import platformRouter from './routes/platform.js';
import widgetRouter from './routes/widget.js';
import { warmupEmbeddings } from './services/embeddings.js';
import { shutdownEvents, sweepEvents } from './services/events.js';
import { startIngestionWorker, stopIngestionWorker } from './services/ingestion.js';
import { logger } from './services/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appsDir = path.resolve(__dirname, '../..');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy ? 1 : false);

app.use(securityHeaders);

/** Per-request id and structured access log (never logs bodies or tokens). */
app.use((req, res, next) => {
  const requestId = req.get('x-request-id') || randomUUID();
  res.setHeader('X-Request-Id', requestId);
  req.requestId = requestId;
  const startedAt = Date.now();

  res.on('finish', () => {
    // SSE streams finish when the client disconnects; log them as events.
    logger.info('request', {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
      ip: req.ip,
    });
  });
  next();
});

// Pasted knowledge documents can be larger than a chat message.
app.use(express.json({ limit: config.security.maxBodyBytes }));

app.use('/api/admin', adminCors);
app.use('/api/platform', adminCors);
app.use('/api/widget', widgetCors);

const staticCacheHeaders = config.isDev
  ? { 'Cache-Control': 'no-store' }
  : { 'Cache-Control': 'public, max-age=3600' };

app.use(
  '/widget',
  express.static(path.join(appsDir, 'widget/public'), {
    setHeaders: (res) => {
      for (const [key, value] of Object.entries(staticCacheHeaders)) {
        res.setHeader(key, value);
      }
    },
  })
);

app.use(
  '/demo',
  contentSecurityPolicy,
  express.static(path.join(appsDir, 'test-site'), {
    setHeaders: (res) => {
      for (const [key, value] of Object.entries(staticCacheHeaders)) {
        res.setHeader(key, value);
      }
    },
  })
);

// The dashboard is a separate Next.js app; the API can redirect to it for convenience.
app.get(['/admin', '/admin/*'], (req, res) => {
  const target = config.dashboardUrl || (config.isDev ? 'http://localhost:3001' : '');
  if (!target) return res.status(404).json({ error: 'Dashboard URL is not configured.' });
  return res.redirect(target);
});

app.get('/', (req, res) => res.redirect('/demo/'));

app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1');
    return res.json({ ok: true, database: 'up', uptimeSeconds: Math.floor(process.uptime()) });
  } catch (error) {
    logger.error('Health check failed', { error });
    return res.status(503).json({ ok: false, database: 'down' });
  }
});

app.get('/api/health/ready', async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT
         (SELECT count(*)::int FROM schema_migrations) AS migrations,
         (SELECT count(*)::int FROM ingestion_jobs WHERE status = 'queued') AS queued_jobs`
    );
    return res.json({
      ok: true,
      database: 'up',
      migrations: rows[0].migrations,
      ingestionQueue: rows[0].queued_jobs,
      llm: config.llm.apiKey ? 'configured' : 'missing',
    });
  } catch (error) {
    logger.error('Readiness check failed', { error });
    return res.status(503).json({ ok: false, database: 'down' });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/platform', platformRouter);
app.use('/api/widget', widgetRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use((req, res) => {
  if (req.accepts('html')) return res.redirect('/demo/');
  return res.status(404).json({ error: 'Not found.' });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }

  const status = Number(error.status) || 500;
  if (status >= 500) {
    logger.error('Unhandled request error', {
      requestId: req.requestId,
      method: req.method,
      path: req.originalUrl,
      error,
    });
  }

  return res.status(status).json({
    error: error.expose && error.message ? error.message : 'Internal server error.',
    ...(error.code && error.expose ? { code: error.code } : {}),
  });
});

const server = app.listen(config.port, config.host, () => {
  logger.info('AskNovaX API listening', {
    port: config.port,
    env: config.env,
    dashboard: `http://localhost:${config.port}/admin/`,
    demo: `http://localhost:${config.port}/demo/`,
  });
  logger.info(
    config.llm.apiKey
      ? 'LLM provider configured'
      : 'LLM provider not configured (set LLM_API_KEY in .env)',
    { baseUrl: config.llm.baseUrl, model: config.llm.model }
  );

  warmupEmbeddings()
    .then(() => logger.info('Embedding model ready', { model: config.embeddings.model }))
    .catch((error) => logger.error('Embedding model could not be loaded', { error }));

  startIngestionWorker().catch((error) =>
    logger.error('Ingestion worker failed to start', { error })
  );
});

// Long-lived SSE streams are kept tidy: drop stale channels every 10 minutes.
const sweepTimer = setInterval(() => sweepEvents(), 10 * 60 * 1000);
sweepTimer.unref();

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info('Shutting down', { signal });

  stopIngestionWorker();
  shutdownEvents();
  clearInterval(sweepTimer);

  const forceExit = setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async () => {
    try {
      await pool.end();
    } catch (error) {
      logger.error('Error closing database pool', { error });
    }
    clearTimeout(forceExit);
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (error) => {
  logger.error('Unhandled promise rejection', { error });
});
process.on('uncaughtException', (error) => {
  logger.error('Uncaught exception', { error });
  shutdown('uncaughtException');
});

export { app, server };
