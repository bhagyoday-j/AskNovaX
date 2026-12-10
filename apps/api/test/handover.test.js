process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.AUTH_SECRET = 'test-secret-0123456789';
process.env.WIDGET_HANDOVER_RATE_LIMIT = '2';
process.env.WIDGET_RATE_WINDOW_MS = '60000';
process.env.ALLOW_MISSING_WIDGET_ORIGIN = 'false';

import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { createFakeDb } from './helpers/fakeDb.js';
import { post, startApi } from './helpers/http.js';

const ORIGIN = 'https://shop.example';

const widget = {
  business_id: 'business-1',
  name: 'Acme Store',
  status: 'active',
  widget_key: 'test-widget-key',
  greeting: 'Hi there',
  appearance: {},
  handover_enabled: true,
  display_name: 'Acme Support',
  launcher_position: 'right',
};

const db = createFakeDb();

mock.module('../src/db.js', {
  namedExports: {
    pool: {},
    query: db.query,
    withTransaction: db.withTransaction,
  },
});

mock.module('../src/services/embeddings.js', {
  namedExports: {
    embedQuery: async () => [],
    embedTexts: async () => [],
    warmupEmbeddings: async () => {},
  },
});

mock.module('../src/services/chat.js', {
  namedExports: {
    generateGroundedAnswer: async () => {
      throw new Error('the handover route must never call the LLM');
    },
  },
});

const { default: widgetRouter } = await import('../src/routes/widget.js');

let api;

before(async () => {
  api = await startApi(widgetRouter);
});

after(async () => {
  await api.close();
});

beforeEach(() => {
  db.state.widget = { ...widget };
  db.state.domains = [ORIGIN];
  db.state.conversations.clear();
  db.state.messages.length = 0;
  db.state.handoverEvents.length = 0;
  db.state.unanswered.length = 0;
});

test('asks for a human and creates a conversation when none exists', async () => {
  const response = await post(
    api.base,
    '/api/widget/handover',
    { widgetKey: widget.widget_key, visitorId: 'visitor-1' },
    { Origin: ORIGIN }
  );

  assert.equal(response.status, 200);
  assert.equal(response.json.mode, 'human');
  assert.equal(response.json.status, 'waiting_for_human');

  const conversation = db.state.conversations.get(response.json.conversationId);
  assert.ok(conversation, 'a conversation row was created');
  assert.equal(conversation.visitor_id, 'visitor-1');
  assert.equal(conversation.status, 'waiting_for_human');
  assert.equal(db.state.handoverEvents[0].event, 'visitor_requested_human');
});

test('rejects handover when the widget has it disabled', async () => {
  db.state.widget.handover_enabled = false;

  const response = await post(
    api.base,
    '/api/widget/handover',
    { widgetKey: widget.widget_key, conversationId: randomUUID(), visitorId: 'visitor-1' },
    { Origin: ORIGIN }
  );

  assert.equal(response.status, 403);
  assert.match(response.json.error, /not available/i);
});

test('rejects an origin outside the workspace allowlist', async () => {
  const response = await post(
    api.base,
    '/api/widget/handover',
    { widgetKey: widget.widget_key, conversationId: randomUUID(), visitorId: 'visitor-1' },
    { Origin: 'https://evil.example' }
  );

  assert.equal(response.status, 403);
  assert.match(response.json.error, /not allowed/i);
});

test('cannot hand over a conversation owned by another visitor', async () => {
  const conversation = db.addConversation({ businessId: widget.business_id, visitorId: 'owner' });

  const response = await post(
    api.base,
    '/api/widget/handover',
    { widgetKey: widget.widget_key, conversationId: conversation.id, visitorId: 'intruder' },
    { Origin: ORIGIN }
  );

  assert.equal(response.status, 404);
});

test('rejects a missing or oversized visitor id', async () => {
  const missing = await post(
    api.base,
    '/api/widget/handover',
    { widgetKey: widget.widget_key, conversationId: randomUUID() },
    { Origin: ORIGIN }
  );
  assert.equal(missing.status, 400);

  const oversized = await post(
    api.base,
    '/api/widget/handover',
    { widgetKey: widget.widget_key, conversationId: randomUUID(), visitorId: 'v'.repeat(101) },
    { Origin: ORIGIN }
  );
  assert.equal(oversized.status, 400);
});

test('does not reopen a resolved conversation', async () => {
  const conversation = db.addConversation({
    businessId: widget.business_id,
    visitorId: 'visitor-closed',
    status: 'closed',
  });

  const response = await post(
    api.base,
    '/api/widget/handover',
    { widgetKey: widget.widget_key, conversationId: conversation.id, visitorId: 'visitor-closed' },
    { Origin: ORIGIN }
  );

  assert.equal(response.status, 409);
});

test('rate limits repeated handover requests', async () => {
  const conversation = db.addConversation({
    businessId: widget.business_id,
    visitorId: 'visitor-rate',
  });
  const body = {
    widgetKey: widget.widget_key,
    conversationId: conversation.id,
    visitorId: 'visitor-rate',
  };

  const first = await post(api.base, '/api/widget/handover', body, { Origin: ORIGIN });
  const second = await post(api.base, '/api/widget/handover', body, { Origin: ORIGIN });
  const third = await post(api.base, '/api/widget/handover', body, { Origin: ORIGIN });

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers.get('retry-after')) >= 1);
  assert.equal(third.headers.get('ratelimit-remaining'), '0');
  assert.match(third.json.error, /too many/i);
});
