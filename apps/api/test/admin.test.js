process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://test:test@127.0.0.1:5432/test';
process.env.AUTH_SECRET = 'test-secret-0123456789';
process.env.PUBLIC_API_BASE = 'https://api.test';
process.env.ADMIN_API_RATE_LIMIT = '200';

import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { createFakeDb } from './helpers/fakeDb.js';
import { startApi } from './helpers/http.js';

const BUSINESS = 'business-1';
const OTHER_BUSINESS = 'business-2';

const widget = {
  business_id: BUSINESS,
  name: 'Acme Store',
  status: 'active',
  widget_key: 'wk_test_key',
  greeting: 'Hi there',
  appearance: { primaryColor: '#6a5fc1' },
  handover_enabled: true,
  display_name: 'Acme Support',
  launcher_position: 'bottom-right',
};

const db = createFakeDb({
  widget,
  members: [
    {
      user_id: 'user-1',
      email: 'admin@acme.test',
      name: 'Acme Admin',
      business_id: BUSINESS,
      business_name: 'Acme Store',
    },
  ],
});

mock.module('../src/db.js', {
  namedExports: {
    pool: {},
    query: db.query,
    withTransaction: db.withTransaction,
  },
});

const { signAccessToken } = await import('../src/utils/auth.js');
const { default: adminRouter } = await import('../src/routes/admin.js');

const token = signAccessToken({ userId: 'user-1', businessId: BUSINESS, scope: 'business' });

let api;

before(async () => {
  api = await startApi(adminRouter, { mount: '/api/admin' });
});

after(async () => {
  await api.close();
});

beforeEach(() => {
  db.state.widget = structuredClone(widget);
  db.state.members[0].user_status = 'active';
  db.state.domains = [];
  db.state.conversations.clear();
  db.state.messages.length = 0;
  db.state.handoverEvents.length = 0;
  db.state.unanswered.length = 0;
});

async function request(path, { method = 'GET', token: auth = token, body } = {}) {
  const response = await fetch(`${api.base}/api/admin${path}`, {
    method,
    headers: {
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, data, headers: response.headers };
}

function otherTenantToken() {
  if (!db.state.members.some((member) => member.business_id === OTHER_BUSINESS)) {
    db.addMember({
      user_id: 'user-2',
      email: 'admin@other.test',
      business_id: OTHER_BUSINESS,
      business_name: 'Other Store',
    });
  }
  return signAccessToken({ userId: 'user-2', businessId: OTHER_BUSINESS, scope: 'business' });
}

test('requires a business admin token', async () => {
  const anonymous = await request('/conversations', { token: '' });
  assert.equal(anonymous.status, 401);

  const platform = signAccessToken({ userId: 'user-1', scope: 'platform' });
  const platformResponse = await request('/conversations', { token: platform });
  assert.equal(platformResponse.status, 401);

  const unknown = signAccessToken({ userId: 'ghost', businessId: BUSINESS, scope: 'business' });
  assert.equal((await request('/conversations', { token: unknown })).status, 401);

  db.state.members[0].user_status = 'disabled';
  const disabled = await request('/conversations');
  db.state.members[0].user_status = 'active';
  assert.equal(disabled.status, 403);
});

test('lists only the business conversations with filters and pagination', async () => {
  const waiting = db.addConversation({
    businessId: BUSINESS,
    visitorId: 'visitor-waiting',
    status: 'waiting_for_human',
  });
  const active = db.addConversation({ businessId: BUSINESS, visitorId: 'visitor-active' });
  db.addConversation({ businessId: OTHER_BUSINESS, visitorId: 'visitor-other' });

  const all = await request('/conversations?pageSize=1');
  assert.equal(all.status, 200);
  assert.equal(all.data.conversations.length, 1, 'pageSize is honored');
  assert.equal(all.data.pagination.total, 2);
  assert.equal(all.data.pagination.totalPages, 2);
  assert.equal(all.data.counts.all, 2);
  assert.equal(all.data.counts.human_requested, 1);
  assert.equal(all.data.counts.ai_active, 1);

  const filtered = await request('/conversations?status=waiting_for_human');
  assert.equal(filtered.data.conversations.length, 1);
  assert.equal(filtered.data.conversations[0].id, waiting.id);
  assert.equal(filtered.data.conversations[0].displayStatus, 'human_requested');
  assert.notEqual(filtered.data.conversations[0].id, active.id);

  const byMode = await request('/conversations?mode=human');
  assert.equal(byMode.data.conversations.length, 1);
  assert.equal(byMode.data.conversations[0].id, waiting.id);

  const other = await request('/conversations', { token: otherTenantToken() });
  assert.equal(other.data.conversations.length, 1);
  assert.equal(other.data.conversations[0].visitorId, 'visitor-other');

  assert.equal((await request('/conversations?status=bogus')).status, 400);
  assert.equal((await request('/conversations?mode=robot')).status, 400);
});

test('returns a transcript and hides other tenants', async () => {
  const conversation = db.addConversation({ businessId: BUSINESS, visitorId: 'visitor-1' });
  db.state.messages.push({
    id: randomUUID(),
    business_id: BUSINESS,
    conversation_id: conversation.id,
    role: 'visitor',
    content: 'Where is my order?',
    citations: [],
    tokens: 0,
    latency_ms: 0,
    sender_user_id: null,
    client_message_id: null,
    metadata: {},
    created_at: new Date().toISOString(),
  });
  db.state.handoverEvents.push({
    id: randomUUID(),
    conversation_id: conversation.id,
    business_id: BUSINESS,
    event: 'visitor_requested_human',
    actor_user_id: null,
    created_at: new Date().toISOString(),
  });
  db.state.unanswered.push({
    business_id: BUSINESS,
    conversation_id: conversation.id,
    question: 'Where is my order?',
    created_at: new Date().toISOString(),
  });

  const response = await request(`/conversations/${conversation.id}`);
  assert.equal(response.status, 200);
  assert.equal(response.data.conversation.id, conversation.id);
  assert.equal(response.data.messages.length, 1);
  assert.equal(response.data.messages[0].content, 'Where is my order?');
  assert.equal(response.data.events[0].event, 'visitor_requested_human');
  assert.equal(response.data.unanswered[0].question, 'Where is my order?');

  assert.equal((await request('/conversations/not-a-uuid')).status, 404);
  assert.equal((await request(`/conversations/${randomUUID()}`)).status, 404);

  const other = db.addConversation({ businessId: OTHER_BUSINESS, visitorId: 'other' });
  assert.equal((await request(`/conversations/${other.id}`)).status, 404);
});

test('takes over, releases, resolves, reopens and marks a conversation read', async () => {
  const conversation = db.addConversation({ businessId: BUSINESS, visitorId: 'visitor-2' });
  conversation.admin_unread_count = 3;

  const takeover = await request(`/conversations/${conversation.id}/takeover`, { method: 'POST' });
  assert.equal(takeover.status, 200);
  assert.equal(takeover.data.status, 'human_active');
  assert.equal(conversation.assigned_user_id, 'user-1');
  assert.ok(db.state.handoverEvents.some((event) => event.event === 'admin_takeover'));

  const read = await request(`/conversations/${conversation.id}/read`, { method: 'POST' });
  assert.equal(read.status, 204);
  assert.equal(conversation.admin_unread_count, 0);

  const release = await request(`/conversations/${conversation.id}/release`, { method: 'POST' });
  assert.equal(release.status, 200);
  assert.equal(release.data.status, 'ai_active');
  assert.equal(conversation.assigned_user_id, null);

  const resolve = await request(`/conversations/${conversation.id}/resolve`, { method: 'POST' });
  assert.equal(resolve.status, 200);
  assert.equal(resolve.data.status, 'closed');

  const reopen = await request(`/conversations/${conversation.id}/reopen`, { method: 'POST' });
  assert.equal(reopen.status, 200);
  assert.equal(reopen.data.status, 'ai_active');

  assert.equal((await request('/conversations/nope/takeover', { method: 'POST' })).status, 404);
  assert.equal((await request(`/conversations/${randomUUID()}/release`, { method: 'POST' })).status, 404);
});

test('sends human replies, takes over implicitly and deduplicates retries', async () => {
  const conversation = db.addConversation({
    businessId: BUSINESS,
    visitorId: 'visitor-3',
    status: 'waiting_for_human',
  });

  const sent = await request(`/conversations/${conversation.id}/messages`, {
    method: 'POST',
    body: { content: 'We are looking into it.' },
  });
  assert.equal(sent.status, 201);
  assert.equal(sent.data.message.role, 'human');
  assert.equal(sent.data.message.content, 'We are looking into it.');
  assert.equal(sent.data.message.senderEmail, 'admin@acme.test');
  assert.equal(sent.data.conversationStatus, 'human_active');
  assert.equal(conversation.status, 'human_active');

  const retried = await request(`/conversations/${conversation.id}/messages`, {
    method: 'POST',
    body: { content: 'We are looking into it.', clientMessageId: 'client-reply-1' },
  });
  const duplicate = await request(`/conversations/${conversation.id}/messages`, {
    method: 'POST',
    body: { content: 'We are looking into it.', clientMessageId: 'client-reply-1' },
  });
  assert.equal(retried.status, 201);
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.data.message.id, retried.data.message.id);
  assert.equal(
    db.state.messages.filter((message) => message.role === 'human').length,
    2,
    'the retried reply is not stored twice'
  );

  assert.equal(
    (await request(`/conversations/${conversation.id}/messages`, { method: 'POST', body: {} })).status,
    400
  );
  assert.equal(
    (
      await request(`/conversations/${conversation.id}/messages`, {
        method: 'POST',
        body: { content: 'x'.repeat(4001) },
      })
    ).status,
    400
  );
  assert.equal(
    (await request('/conversations/not-a-uuid/messages', { method: 'POST', body: { content: 'Hi' } }))
      .status,
    404
  );

  conversation.status = 'closed';
  const closed = await request(`/conversations/${conversation.id}/messages`, {
    method: 'POST',
    body: { content: 'One more thing' },
  });
  assert.equal(closed.status, 409);

  const other = db.addConversation({ businessId: OTHER_BUSINESS, visitorId: 'other' });
  assert.equal(
    (await request(`/conversations/${other.id}/messages`, { method: 'POST', body: { content: 'Hi' } }))
      .status,
    404
  );
});

test('returns widget settings with an install snippet', async () => {
  db.addDomain(BUSINESS, 'https://shop.example');

  const response = await request('/settings');
  assert.equal(response.status, 200);
  assert.equal(response.data.settings.widgetKey, widget.widget_key);
  assert.equal(response.data.settings.displayName, 'Acme Support');
  assert.equal(response.data.settings.primaryColor, '#6a5fc1');
  assert.equal(response.data.settings.allowedDomains[0].domain, 'https://shop.example');
  assert.match(response.data.installSnippet, /api\.test\/widget\/loader\.js/);
  assert.match(response.data.installSnippet, new RegExp(widget.widget_key));
  assert.equal(response.data.apiBase, 'https://api.test');
});

test('updates settings, normalizes and deduplicates domains', async () => {
  const response = await request('/settings', {
    method: 'PUT',
    body: {
      displayName: 'Acme Helpdesk',
      greeting: 'Hello! How can we help?',
      primaryColor: '#AABBCC',
      launcherPosition: 'bottom-left',
      handoverEnabled: false,
      allowedDomains: ['https://Shop.Example/', 'shop.example', '*.example.org'],
    },
  });

  assert.equal(response.status, 200);
  assert.equal(response.data.settings.displayName, 'Acme Helpdesk');
  assert.equal(response.data.settings.greeting, 'Hello! How can we help?');
  assert.equal(response.data.settings.primaryColor, '#aabbcc');
  assert.equal(response.data.settings.launcherPosition, 'bottom-left');
  assert.equal(response.data.settings.handoverEnabled, false);
  assert.deepEqual(
    response.data.settings.allowedDomains.map((entry) => entry.domain),
    ['https://shop.example', 'https://*.example.org']
  );
  assert.equal(db.state.widget.display_name, 'Acme Helpdesk');

  const saved = await request('/settings');
  assert.equal(saved.data.settings.displayName, 'Acme Helpdesk');
});

test('validates settings input', async () => {
  const invalid = [
    { displayName: '' },
    { displayName: 'x'.repeat(81) },
    { greeting: '' },
    { primaryColor: 'blue' },
    { launcherPosition: 'top-center' },
    { allowedDomains: 'not-an-array' },
    { allowedDomains: ['not a domain'] },
    { allowedDomains: Array.from({ length: 21 }, (_, index) => `site-${index}.example`) },
  ];

  for (const body of invalid) {
    const response = await request('/settings', { method: 'PUT', body });
    assert.equal(response.status, 400, `expected 400 for ${JSON.stringify(body)}`);
  }
});

test('adds an allowed domain and enforces the domain cap', async () => {
  const response = await request('/settings/domains', {
    method: 'POST',
    body: { domain: 'example.com' },
  });
  assert.equal(response.status, 201);
  assert.equal(response.data.domain.domain, 'https://example.com');
  assert.deepEqual(
    response.data.settings.allowedDomains.map((entry) => entry.domain),
    ['https://example.com']
  );

  const invalid = await request('/settings/domains', {
    method: 'POST',
    body: { domain: 'not a domain' },
  });
  assert.equal(invalid.status, 400);

  const duplicate = await request('/settings/domains', {
    method: 'POST',
    body: { domain: 'https://example.com/' },
  });
  assert.equal(duplicate.status, 201);
  assert.equal(
    db.state.domains.filter((entry) => entry.domain === 'https://example.com').length,
    1,
    'the same domain is not stored twice'
  );

  for (let index = 0; index < 19; index += 1) {
    db.addDomain(BUSINESS, `https://site-${index}.example`);
  }
  const atCap = await request('/settings/domains', {
    method: 'POST',
    body: { domain: 'https://over.example' },
  });
  assert.equal(atCap.status, 400);
});

test('removes a domain without crossing tenant boundaries', async () => {
  const own = db.addDomain(BUSINESS, 'https://shop.example');
  const foreign = db.addDomain(OTHER_BUSINESS, 'https://other.example');

  const crossTenant = await request(`/settings/domains/${foreign.id}`, { method: 'DELETE' });
  assert.equal(crossTenant.status, 404);
  assert.ok(
    db.state.domains.some((entry) => entry.domain === 'https://other.example'),
    'another tenant domain is untouched'
  );

  const removed = await request(`/settings/domains/${own.id}`, { method: 'DELETE' });
  assert.equal(removed.status, 204);
  assert.ok(!db.state.domains.some((entry) => entry.domain === 'https://shop.example'));

  assert.equal((await request('/settings/domains/not-a-uuid', { method: 'DELETE' })).status, 404);
  assert.equal((await request(`/settings/domains/${randomUUID()}`, { method: 'DELETE' })).status, 404);
});
