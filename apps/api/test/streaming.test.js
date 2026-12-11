process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.AUTH_SECRET = 'test-secret-0123456789';
// The route answers 503 without a configured provider key; the chat service is
// mocked, so any non-empty value keeps the suite independent of a local .env.
process.env.LLM_API_KEY = 'test-llm-key';
process.env.WIDGET_API_RATE_LIMIT = '100';
process.env.WIDGET_RATE_WINDOW_MS = '60000';
process.env.ALLOW_MISSING_WIDGET_ORIGIN = 'false';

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

const chunk = {
  chunk_id: 'chunk-1',
  document_id: 'doc-1',
  content: 'Returns are accepted within 30 days of delivery.',
  metadata: {},
  title: 'Returns FAQ',
  type: 'faq',
  similarity: '0.91',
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
    embedQuery: async () => Array.from({ length: 384 }, () => 0.01),
    embedTexts: async () => [],
    warmupEmbeddings: async () => {},
  },
});

let chatCalls = [];
let chatImpl;

mock.module('../src/services/chat.js', {
  namedExports: {
    generateGroundedAnswer: (args) => {
      chatCalls.push(args);
      return chatImpl(args);
    },
  },
});

const { default: widgetRouter } = await import('../src/routes/widget.js');

let api;
let visitorCounter = 0;

before(async () => {
  api = await startApi(widgetRouter);
});

after(async () => {
  await api.close();
});

beforeEach(() => {
  visitorCounter += 1;
  db.state.widget = { ...widget };
  db.state.domains = [ORIGIN];
  db.state.chunks = [{ ...chunk }];
  db.state.conversations.clear();
  db.state.messages.length = 0;
  db.state.handoverEvents.length = 0;
  db.state.unanswered.length = 0;
  db.state.usage.length = 0;
  chatCalls = [];

  chatImpl = async ({ onToken }) => {
    onToken('Hello ');
    onToken('world');
    return {
      answered: true,
      answer: 'Hello world',
      promptTokens: 12,
      completionTokens: 4,
      usageEstimated: false,
    };
  };
});

const visitorId = () => `visitor-${visitorCounter}`;

function headers() {
  return { Origin: ORIGIN };
}

function events(frames) {
  return frames.map((frame) => frame.event);
}

test('streams a grounded answer with sources and records the assistant message', async () => {
  const response = await post(
    api.base,
    '/api/widget/messages',
    { widgetKey: widget.widget_key, message: 'What is your return policy?', visitorId: visitorId() },
    headers()
  );

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  assert.deepEqual(events(response.frames), ['meta', 'sources', 'token', 'token', 'done']);

  const [meta, sources, firstToken, secondToken, done] = response.frames;
  assert.equal(meta.data.mode, 'ai');
  assert.equal(sources.data.answered, true);
  assert.equal(sources.data.sources[0].title, 'Returns FAQ');
  assert.equal(firstToken.data.text + secondToken.data.text, 'Hello world');
  assert.equal(done.data.answered, true);
  assert.equal(done.data.mode, 'ai');
  assert.equal(done.data.sources.length, 1);

  assert.equal(chatCalls.length, 1);
  assert.equal(chatCalls[0].sources.length, 1, 'the fitted source was given to the model');
  assert.equal(chatCalls[0].sources[0].index, 1);

  const assistant = db.state.messages.find((message) => message.role === 'assistant');
  assert.equal(assistant.content, 'Hello world');
  assert.equal(assistant.citations.length, 1);
  assert.equal(db.state.usage.length, 1);
});

test('falls back and requests a human when retrieval finds nothing', async () => {
  db.state.chunks = [];

  const response = await post(
    api.base,
    '/api/widget/messages',
    { widgetKey: widget.widget_key, message: 'Do you ship to Mars?', visitorId: visitorId() },
    headers()
  );

  assert.deepEqual(events(response.frames), ['meta', 'sources', 'token', 'handover', 'done']);

  const [, sources, token, handover, done] = response.frames;
  assert.equal(sources.data.answered, false);
  assert.match(token.data.text, /don't have that information/i);
  assert.equal(handover.data.mode, 'human');
  assert.equal(handover.data.reason, 'ai_could_not_answer');
  assert.equal(done.data.answered, false);
  assert.equal(done.data.mode, 'human');
  assert.equal(done.data.handoverRequested, true);

  assert.equal(chatCalls.length, 0, 'the LLM is skipped when nothing is relevant');

  const conversation = db.state.conversations.get(done.data.conversationId);
  assert.equal(conversation.status, 'waiting_for_human');
  assert.equal(db.state.unanswered.length, 1);
  assert.equal(db.state.unanswered[0].question, 'Do you ship to Mars?');

  const assistant = db.state.messages.find((message) => message.role === 'assistant');
  assert.match(assistant.content, /don't have that information/i);
  assert.deepEqual(assistant.citations, []);
});

test('streams the human mode handshake without invoking the AI', async () => {
  const conversation = db.addConversation({
    businessId: widget.business_id,
    visitorId: 'visitor-human',
    status: 'waiting_for_human',
  });
  db.state.handoverEvents.push({
    id: 'handover-1',
    conversation_id: conversation.id,
    business_id: widget.business_id,
    event: 'visitor_requested_human',
    actor_user_id: null,
    created_at: new Date().toISOString(),
  });

  const response = await post(
    api.base,
    '/api/widget/messages',
    {
      widgetKey: widget.widget_key,
      conversationId: conversation.id,
      message: 'Any update?',
      visitorId: 'visitor-human',
    },
    headers()
  );

  assert.deepEqual(events(response.frames), ['meta', 'mode', 'token', 'done']);
  assert.equal(response.frames[1].data.mode, 'human');
  assert.equal(response.frames[1].data.humanRequested, true);
  assert.match(response.frames[2].data.text, /team/i, 'the visitor is told who will reply');
  assert.equal(response.frames[3].data.answered, false);
  assert.equal(response.frames[3].data.mode, 'human');
  assert.equal(chatCalls.length, 0);
  assert.equal(db.state.messages.length, 1, 'only the visitor message is stored');
});

test('keeps answering with the AI after an automatic handover escalation', async () => {
  const conversation = db.addConversation({
    businessId: widget.business_id,
    visitorId: 'visitor-escalated',
    status: 'waiting_for_human',
  });
  db.state.handoverEvents.push({
    id: 'handover-1',
    conversation_id: conversation.id,
    business_id: widget.business_id,
    event: 'ai_could_not_answer',
    actor_user_id: null,
    created_at: new Date().toISOString(),
  });

  const response = await post(
    api.base,
    '/api/widget/messages',
    {
      widgetKey: widget.widget_key,
      conversationId: conversation.id,
      message: 'What is your return policy?',
      visitorId: 'visitor-escalated',
    },
    headers()
  );

  assert.deepEqual(events(response.frames), ['meta', 'sources', 'token', 'token', 'done']);
  assert.equal(response.frames.at(-1).data.answered, true);
  assert.equal(chatCalls.length, 1, 'an auto-escalated conversation still gets AI answers');
  assert.equal(
    db.state.conversations.get(conversation.id).status,
    'ai_active',
    'a successful answer clears the escalation'
  );
  const assistant = db.state.messages.find((message) => message.role === 'assistant');
  assert.equal(assistant.content, 'Hello world');
});

test('rejects messages longer than the input limit', async () => {
  const response = await post(
    api.base,
    '/api/widget/messages',
    { widgetKey: widget.widget_key, message: 'x'.repeat(2001), visitorId: visitorId() },
    headers()
  );

  assert.equal(response.status, 400);
  assert.match(response.json.error, /2000/);
  assert.equal(chatCalls.length, 0);
});

test('rejects an origin outside the workspace allowlist', async () => {
  const response = await post(
    api.base,
    '/api/widget/messages',
    { widgetKey: widget.widget_key, message: 'Hello', visitorId: visitorId() },
    { Origin: 'https://evil.example' }
  );

  assert.equal(response.status, 403);
  assert.equal(chatCalls.length, 0);
});

test('rejects an unknown widget key', async () => {
  const response = await post(
    api.base,
    '/api/widget/messages',
    { widgetKey: 'not-a-key', message: 'Hello', visitorId: visitorId() },
    headers()
  );

  assert.equal(response.status, 404);
});

test('emits an error event when the model fails mid-stream', async () => {
  chatImpl = async () => {
    throw new Error('provider exploded');
  };

  const response = await post(
    api.base,
    '/api/widget/messages',
    { widgetKey: widget.widget_key, message: 'What is your return policy?', visitorId: visitorId() },
    headers()
  );

  assert.deepEqual(events(response.frames), ['meta', 'sources', 'error']);
  assert.match(response.frames[2].data.error, /temporarily unavailable/i);
  assert.equal(db.state.messages.filter((message) => message.role === 'assistant').length, 0);
});

test('replays a stored answer for a retried client message id', async () => {
  const body = {
    widgetKey: widget.widget_key,
    message: 'What is your return policy?',
    visitorId: visitorId(),
    clientMessageId: 'client-message-1',
  };

  const first = await post(api.base, '/api/widget/messages', body, headers());
  assert.equal(first.frames.at(-1).data.answered, true);
  assert.equal(chatCalls.length, 1);

  const retry = { ...body, conversationId: first.frames[0].data.conversationId };
  const second = await post(api.base, '/api/widget/messages', retry, headers());
  assert.equal(second.status, 200);
  assert.equal(second.frames.at(-1).data.replayed, true);
  assert.equal(chatCalls.length, 1, 'a retry never generates a second answer');
  assert.equal(
    db.state.messages.filter((message) => message.role === 'assistant').length,
    1,
    'no duplicate assistant message is stored'
  );
});
