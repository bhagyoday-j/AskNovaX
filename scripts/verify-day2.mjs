import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const BASE = (process.env.VERIFY_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(
  /\/+$/,
  ''
);

const ADMIN = { email: process.env.VERIFY_ADMIN_EMAIL || 'admin@demo.test', password: process.env.SEED_ADMIN_PASSWORD || 'demo1234' };
const CONTOSO = { email: 'admin@contoso.test', password: process.env.SEED_ADMIN_PASSWORD || 'demo1234' };
const FAQ_TITLE = 'Verification FAQ: returns';
const FAQ_QUESTION = 'What is the verification return policy?';
const FAQ_ANSWER =
  'Verification Store accepts returns within 30 days of delivery for unused items in original packaging. Refunds are issued to the original payment method within 5 business days.';
const RELATED_QUESTION = 'What is the verification return policy?';
const UNRELATED_QUESTION = 'Can you help me file my personal income taxes?';

const results = [];
const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL }) : null;

function pass(message) {
  results.push({ ok: true, message });
  console.log(`PASS  ${message}`);
}

function fail(message) {
  results.push({ ok: false, message });
  console.error(`FAIL  ${message}`);
}

function assert(condition, message) {
  if (condition) pass(message);
  else fail(message);
  return Boolean(condition);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(endpoint, { method = 'GET', token, body } = {}) {
  const response = await fetch(BASE + endpoint, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  return { status: response.status, data };
}

async function login(credentials) {
  const { status, data } = await api('/api/admin/login', {
    method: 'POST',
    body: credentials,
  });
  if (status !== 200 || !data?.token) {
    throw new Error(`Login failed for ${credentials.email}: ${status} ${data?.error || ''}`);
  }
  return data;
}

async function waitForReady(token, documentId, timeoutMs = 180000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const { status, data } = await api(`/api/admin/knowledge/${documentId}`, { token });
    if (status !== 200) throw new Error(`Document lookup failed: ${status}`);

    const document = data.document;
    if (document.status === 'ready') return document;
    if (document.status === 'failed') {
      throw new Error(`Ingestion failed: ${document.error || 'unknown error'}`);
    }
    await sleep(1000);
  }
  throw new Error('Timed out waiting for document ingestion.');
}

async function askWidget(widgetKey, question) {
  const response = await fetch(`${BASE}/api/widget/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ widgetKey, message: question }),
  });

  if (!response.ok) {
    let detail = null;
    try {
      detail = await response.json();
    } catch {
      detail = null;
    }
    throw new Error(`Widget request failed: ${response.status} ${detail?.error || ''}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const events = [];
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let boundary;
    while ((boundary = buffer.match(/\r?\n\r?\n/))) {
      const block = buffer.slice(0, boundary.index);
      buffer = buffer.slice(boundary.index + boundary[0].length);

      let event = 'message';
      const dataLines = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      try {
        events.push([event, JSON.parse(dataLines.join('\n'))]);
      } catch {
        /* ignore malformed frame */
      }
    }
  }

  const find = (name) => events.find(([event]) => event === name)?.[1];
  const text = events
    .filter(([event]) => event === 'token')
    .map(([, payload]) => payload.text)
    .join('');

  return {
    text,
    sources: find('sources')?.sources || [],
    done: find('done') || null,
    error: find('error') || null,
  };
}

async function cleanupVerificationDocuments(token) {
  const { data } = await api('/api/admin/knowledge', { token });
  for (const document of data?.documents || []) {
    if (document.title.startsWith('Verification FAQ')) {
      await api(`/api/admin/knowledge/${document.id}`, { method: 'DELETE', token });
    }
  }
}

async function main() {
  console.log(`Verifying AskNovaX Day 2 against ${BASE}\n`);

  const health = await api('/api/health');
  if (health.status !== 200) throw new Error('API health check failed. Start the server first.');

  const demo = await login(ADMIN);
  const contoso = await login(CONTOSO);
  assert(demo.business.name === 'AskNovaX Demo Store', 'Demo admin logs into the demo business');
  assert(contoso.business.name === 'Contoso Bikes', 'Second admin logs into a separate business');

  await cleanupVerificationDocuments(demo.token);

  // 1-2. Add a FAQ and wait for chunking + local embeddings.
  const created = await api('/api/admin/knowledge/faq', {
    method: 'POST',
    token: demo.token,
    body: { title: FAQ_TITLE, question: FAQ_QUESTION, answer: FAQ_ANSWER },
  });
  if (created.status !== 201) {
    throw new Error(`FAQ creation failed: ${created.status} ${created.data?.error || ''}`);
  }
  const documentId = created.data.document.id;
  pass(`FAQ created (${documentId})`);

  const ready = await waitForReady(demo.token, documentId);
  assert(ready.status === 'ready', 'FAQ document reached ready status');
  assert(ready.chunks?.length > 0, 'FAQ produced embedded chunks');

  // 3-5. Ask a related question: grounded answer + citation.
  const related = await askWidget('demo-widget-key', RELATED_QUESTION);
  assert(!related.error, 'Related question completed without a stream error');
  assert(related.sources.some((source) => source.title === FAQ_TITLE), 'Answer cites the correct FAQ');
  assert(/30\s*days/i.test(related.text), 'Answer uses the FAQ content (30-day return window)');
  assert(related.done?.answered === true, 'Related question was answered');
  assert(/\[1\]/.test(related.text), 'Answer includes the matching source marker');

  // 6. Ask an unrelated question: no unsupported answer.
  const unrelated = await askWidget('demo-widget-key', UNRELATED_QUESTION);
  assert(unrelated.error === null, 'Unrelated question completed without a stream error');
  assert(unrelated.sources.length === 0, 'Unrelated question retrieved no knowledge');
  assert(/don't have that information/i.test(unrelated.text), 'Unrelated question returned the fallback');
  assert(unrelated.done?.answered === false, 'Unrelated question is marked unanswered');

  const unanswered = await api('/api/admin/unanswered', { token: demo.token });
  assert(
    (unanswered.data?.questions || []).some((row) => row.question === UNRELATED_QUESTION),
    'Unanswered question was saved for the business admin'
  );

  // 7. Tenant isolation.
  const otherDocument = await api(`/api/admin/knowledge/${documentId}`, { token: contoso.token });
  assert(otherDocument.status === 404, "Second business cannot read the first business's document");

  const otherDelete = await api(`/api/admin/knowledge/${documentId}`, {
    method: 'DELETE',
    token: contoso.token,
  });
  assert(otherDelete.status === 404, "Second business cannot delete the first business's document");

  const contosoRelated = await askWidget('contoso-widget-key', RELATED_QUESTION);
  assert(contosoRelated.sources.length === 0, "Second business's widget retrieves no demo knowledge");
  assert(contosoRelated.done?.answered === false, "Second business's widget cannot answer from demo knowledge");

  // Persisted citations for the grounded answer.
  if (pool) {
    const conversationId = related.done?.conversationId;
    const { rows } = await pool.query(
      `SELECT citations FROM messages
        WHERE conversation_id = $1 AND role = 'assistant'
        ORDER BY created_at DESC LIMIT 1`,
      [conversationId]
    );
    const citations = rows[0]?.citations || [];
    assert(
      Array.isArray(citations) && citations.some((citation) => citation.documentId === documentId),
      'Citations are persisted with the assistant message'
    );
  }

  // Clean up the verification FAQ so repeated runs stay deterministic.
  await api(`/api/admin/knowledge/${documentId}`, { method: 'DELETE', token: demo.token });

  const failures = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failures.length}/${results.length} checks passed.`);
  if (failures.length > 0) {
    console.error('Day 2 verification FAILED.');
    process.exitCode = 1;
  } else {
    console.log('Day 2 verification PASSED.');
  }
}

main()
  .catch((error) => {
    console.error('\nVerification error:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (pool) await pool.end().catch(() => {});
  });
