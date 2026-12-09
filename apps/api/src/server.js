import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { config } from './config.js';
import { pool, query } from './db.js';
import adminRouter from './routes/admin.js';
import widgetRouter from './routes/widget.js';
import { warmupEmbeddings } from './services/embeddings.js';
import { startIngestionWorker } from './services/ingestion.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appsDir = path.resolve(__dirname, '../..');

const app = express();
app.disable('x-powered-by');
// Pasted knowledge documents can be larger than a chat message.
app.use(express.json({ limit: '1mb' }));

// The widget API is public and credential-free; tenancy is enforced per request.
app.use('/api/widget', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

const cacheHeaders = config.isDev ? { 'Cache-Control': 'no-store' } : {};

app.use(
  '/widget',
  express.static(path.join(appsDir, 'widget/public'), {
    setHeaders: (res) => {
      for (const [key, value] of Object.entries(cacheHeaders)) {
        res.setHeader(key, value);
      }
    },
  })
);

app.use('/demo', express.static(path.join(appsDir, 'test-site'), {
  setHeaders: (res) => {
    for (const [key, value] of Object.entries(cacheHeaders)) {
      res.setHeader(key, value);
    }
  },
}));

app.get('/', (req, res) => res.redirect('/demo/'));

app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1');
    return res.json({ ok: true, database: 'up' });
  } catch (error) {
    return res.status(503).json({ ok: false, database: 'down', error: error.message });
  }
});

app.use('/api/admin', adminRouter);
app.use('/api/widget', widgetRouter);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('[server]', error);
  return res.status(error.status || 500).json({
    error: error.expose ? error.message : 'Internal server error.',
  });
});

const server = app.listen(config.port, () => {
  console.log(`AskNovaX API listening on http://localhost:${config.port}`);
  console.log(`Demo site:   http://localhost:${config.port}/demo/`);
  console.log(
    config.llm.apiKey
      ? `LLM provider: ${config.llm.baseUrl} (${config.llm.model})`
      : 'LLM provider: not configured (set LLM_API_KEY in .env)'
  );

  warmupEmbeddings()
    .then(() => console.log(`[embeddings] ready (${config.embeddings.model})`))
    .catch((error) =>
      console.error('[embeddings] model could not be loaded:', error.message)
    );

  startIngestionWorker().catch((error) =>
    console.error('[ingestion] worker failed to start:', error.message)
  );
});

async function shutdown() {
  server.close();
  await pool.end();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
