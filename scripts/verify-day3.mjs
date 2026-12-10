/**
 * End-to-end verification for the dashboard, human handover, widget settings,
 * usage tracking and platform admin.
 *
 * Requires the API to be running with a configured LLM key for the AI answer
 * assertions. Usage:
 *   node scripts/verify-day3.mjs
 *   VERIFY_BASE_URL=http://localhost:3000 node scripts/verify-day3.mjs
 */
const BASE = (process.env.VERIFY_BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');
const ORIGIN = process.env.VERIFY_ORIGIN || 'https://verify.asknovax.test';
const EMAIL = process.env.VERIFY_EMAIL || 'verify-day3@asknovax.test';
const PASSWORD = process.env.VERIFY_PASSWORD || 'Verify12345';
const BUSINESS_NAME = 'Verify Day 3 Support';
const DEMO_EMAIL = process.env.VERIFY_DEMO_EMAIL || 'admin@demo.test';
const DEMO_PASSWORD = process.env.VERIFY_DEMO_PASSWORD || 'demo1234';
const SUPER_EMAIL = process.env.VERIFY_SUPER_EMAIL || 'super@asknovax.test';
const SUPER_PASSWORD = process.env.VERIFY_SUPER_PASSWORD || 'demo1234';

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.error(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(path, { method = 'GET', token, body, origin, formData } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;

  let payload;
  if (formData) payload = formData;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const response = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: response.status, ok: response.ok, data, headers: response.headers };
}

function parseFrame(frame) {
  let event = 'message';
  const dataLines = [];
  frame.split(/\r?\n/).forEach((line) => {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
  });
  if (!dataLines.length) return null;
  try {
    return { event, data: JSON.parse(dataLines.join('\n')) };
  } catch {
    return null;
  }
}

/** Reads an SSE response until `done`/`error` or the timeout. */
async function readSse(path, { method = 'POST', token, body, origin, timeoutMs = 120000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = { Accept: 'text/event-stream' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (origin) headers.Origin = origin;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: controller.signal,
  });

  if (!response.ok || !response.body) {
    clearTimeout(timer);
    const detail = await response.json().catch(() => null);
    return { status: response.status, events: [], error: detail };
  }

  const events = [];
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let boundary;
      while ((boundary = buffer.match(/\r?\n\r?\n/))) {
        const frame = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const parsed = parseFrame(frame);
        if (!parsed) continue;
        events.push(parsed);
        if (parsed.event === 'done' || parsed.event === 'error') {
          clearTimeout(timer);
          return { status: response.status, events };
        }
      }
    }
  } catch {
    /* aborted or connection dropped */
  } finally {
    clearTimeout(timer);
    try {
      reader.cancel().catch(() => {});
    } catch {
      /* ignore */
    }
  }

  return { status: response.status, events };
}

async function openLive(path, { origin } = {}) {
  const controller = new AbortController();
  const live = { events: [], closed: false, close: () => controller.abort() };

  const response = await fetch(`${BASE}${path}`, {
    headers: { Accept: 'text/event-stream', ...(origin ? { Origin: origin } : {}) },
    signal: controller.signal,
  });
  live.status = response.status;

  if (!response.ok || !response.body) {
    live.error = await response.json().catch(() => null);
    return live;
  }

  (async () => {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary;
        while ((boundary = buffer.match(/\r?\n\r?\n/))) {
          const frame = buffer.slice(0, boundary.index);
          buffer = buffer.slice(boundary.index + boundary[0].length);
          const parsed = parseFrame(frame);
          if (parsed) live.events.push(parsed);
        }
      }
    } catch {
      /* aborted */
    } finally {
      live.closed = true;
    }
  })();

  live.mark = () => live.events.length;

  /**
   * Waits for a *new* event after `after` (and matching `predicate`). Using a
   * snapshot avoids matching a buffered event from earlier in the test.
   */
  live.waitFor = async (eventName, timeout = 12000, predicate = null, after = 0) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeout) {
      const match = live.events
        .slice(after)
        .find((event) => event.event === eventName && (!predicate || predicate(event)));
      if (match) return match;
      if (live.closed) break;
      await sleep(100);
    }
    return null;
  };

  return live;
}

function conversationMessages(transcript) {
  return transcript?.data?.messages || [];
}

function tokensOf(result) {
  return result.events
    .filter((event) => event.event === 'token')
    .map((event) => event.data.text)
    .join('');
}

function doneEvent(result) {
  return result.events.find((event) => event.event === 'done')?.data || null;
}

async function waitForDocument(token, documentId, timeoutMs = 150000) {
  const startedAt = Date.now();
  let last = null;
  while (Date.now() - startedAt < timeoutMs) {
    const result = await request('/api/admin/knowledge', { token });
    last = result.data?.documents?.find((doc) => doc.id === documentId);
    if (last?.status === 'ready') return last;
    if (last?.status === 'failed') return last;
    await sleep(2000);
  }
  return last;
}

async function main() {
  console.log(`Verifying AskNovaX Day 3 against ${BASE}\n`);

  /* ------------------------------- Health -------------------------------- */
  const health = await request('/api/health');
  check('Health endpoint is up', health.ok && health.data?.database === 'up', JSON.stringify(health.data));
  const readiness = await request('/api/health/ready');
  check('Readiness reports database and migrations', readiness.ok && readiness.data?.migrations >= 3);

  /* ------------------------------- Logins -------------------------------- */
  const demoLogin = await request('/api/admin/login', {
    method: 'POST',
    body: { email: DEMO_EMAIL, password: DEMO_PASSWORD },
  });
  check('Business admin can sign in', demoLogin.ok && Boolean(demoLogin.data?.token));
  const demoToken = demoLogin.data?.token;

  const badLogin = await request('/api/admin/login', {
    method: 'POST',
    body: { email: DEMO_EMAIL, password: 'definitely-wrong' },
  });
  check('Invalid credentials are rejected', badLogin.status === 401);

  const superLogin = await request('/api/platform/login', {
    method: 'POST',
    body: { email: SUPER_EMAIL, password: SUPER_PASSWORD },
  });
  check('Super admin can sign in', superLogin.ok && Boolean(superLogin.data?.token));
  const superToken = superLogin.data?.token;

  check('Business token cannot access platform APIs', (await request('/api/platform/stats', { token: demoToken })).status === 401);
  check('Platform token cannot access business APIs', (await request('/api/admin/me', { token: superToken })).status === 401);

  /* --------------------------- Registration ------------------------------ */
  let register = await request('/api/auth/register', {
    method: 'POST',
    body: {
      businessName: BUSINESS_NAME,
      email: EMAIL,
      password: PASSWORD,
      name: 'Verification Admin',
      website: ORIGIN,
    },
  });

  if (register.status === 409) {
    const login = await request('/api/admin/login', {
      method: 'POST',
      body: { email: EMAIL, password: PASSWORD },
    });
    check('Existing verification workspace can sign in', login.ok);
    register = {
      status: 200,
      ok: true,
      data: { ...login.data, business: login.data.business },
    };
  } else {
    check('Public business registration succeeds', register.status === 201);
  }

  let verifyToken = register.data?.token;
  let verifyBusinessId = register.data?.business?.id;
  let widgetKey = register.data?.widget?.widgetKey;

  if (!widgetKey) {
    const settings = await request('/api/admin/settings', { token: verifyToken });
    widgetKey = settings.data?.settings?.widgetKey;
  }
  check('Workspace exposes a widget key', Boolean(widgetKey), widgetKey);
  check('Registration never creates a super admin', register.data?.user?.platform_role === undefined || register.data?.user?.platform_role === null);

  /* ----------------------- Widget config & origins ----------------------- */
  const configAllowed = await request(`/api/widget/config?key=${encodeURIComponent(widgetKey)}`, {
    origin: ORIGIN,
  });
  check(
    'Widget config loads for an allowed origin',
    configAllowed.ok && Boolean(configAllowed.data?.displayName),
    JSON.stringify(configAllowed.data)
  );
  check(
    'Widget config never exposes secrets',
    !/apiKey|api_key|secret|llm|password/i.test(JSON.stringify(configAllowed.data || {})),
    JSON.stringify(configAllowed.data)
  );

  const configBlocked = await request(`/api/widget/config?key=${encodeURIComponent(widgetKey)}`, {
    origin: 'https://evil.example',
  });
  check('Widget config rejects a disallowed origin', configBlocked.status === 403);

  /* ----------------------------- Knowledge ------------------------------- */
  const faqQuestion = 'What is the return policy?';
  const faqAnswer = 'Returns are accepted within 30 days of delivery for unused items in original packaging.';

  // Remove leftovers from an interrupted previous run before adding the FAQ.
  const existing = await request('/api/admin/knowledge', { token: verifyToken });
  for (const document of existing.data?.documents || []) {
    if (document.title === 'Return policy') {
      await request(`/api/admin/knowledge/${document.id}`, { method: 'DELETE', token: verifyToken });
    }
  }

  const faq = await request('/api/admin/knowledge/faq', {
    method: 'POST',
    token: verifyToken,
    body: { question: faqQuestion, answer: faqAnswer, title: 'Return policy' },
  });
  check('Admin can add an FAQ', faq.status === 201, JSON.stringify(faq.data));
  const faqId = faq.data?.document?.id;

  const duplicate = await request('/api/admin/knowledge/faq', {
    method: 'POST',
    token: verifyToken,
    body: { question: faqQuestion, answer: faqAnswer, title: 'Return policy' },
  });
  check('Duplicate knowledge is rejected', duplicate.status === 409);

  const readyDoc = await waitForDocument(verifyToken, faqId);
  check('FAQ is chunked and embedded (ready)', readyDoc?.status === 'ready', readyDoc?.status);
  check('FAQ has at least one chunk', Number(readyDoc?.chunk_count) > 0, String(readyDoc?.chunk_count));

  /* --------------------------- Widget AI flow ---------------------------- */
  const visitorId = `verify_visitor_${Date.now()}`;
  const firstMessage = 'What is your return policy?';
  const clientMessageId = `verify-${Date.now()}`;

  const aiResult = await readSse('/api/widget/messages', {
    origin: ORIGIN,
    body: { widgetKey, message: firstMessage, visitorId, clientMessageId },
  });
  check('Widget message returns an SSE stream', aiResult.status === 200, String(aiResult.status));
  const conversationId = aiResult.events.find((event) => event.event === 'meta')?.data?.conversationId;
  check('Widget returns a conversation id', Boolean(conversationId));
  const sources = aiResult.events.find((event) => event.event === 'sources')?.data?.sources || [];
  check('RAG retrieves at least one source', sources.length > 0, JSON.stringify(aiResult.error || {}));
  const aiDone = doneEvent(aiResult);
  check('AI answers the grounded question', aiDone?.answered === true, tokensOf(aiResult).slice(0, 200));
  check('AI reply includes text', tokensOf(aiResult).trim().length > 0);

  let transcript = await request(`/api/admin/conversations/${conversationId}`, { token: verifyToken });
  const firstAssistant = conversationMessages(transcript).filter((message) => message.role === 'assistant');
  check('Assistant message is persisted with citations', firstAssistant.length === 1 && firstAssistant[0].citations.length > 0);

  // Retry with the same client id must replay, not double-answer.
  const retry = await readSse('/api/widget/messages', {
    origin: ORIGIN,
    body: { widgetKey, conversationId, message: firstMessage, visitorId, clientMessageId },
  });
  const retryDone = doneEvent(retry);
  check('Retried message is idempotent', retryDone?.replayed === true, JSON.stringify(retry.events));
  transcript = await request(`/api/admin/conversations/${conversationId}`, { token: verifyToken });
  check(
    'Retry does not create a second AI answer',
    conversationMessages(transcript).filter((message) => message.role === 'assistant').length === 1
  );

  /* ------------------------- Handover: request --------------------------- */
  const handover = await request('/api/widget/handover', {
    method: 'POST',
    origin: ORIGIN,
    body: { widgetKey, conversationId, visitorId },
  });
  check('Visitor can request a human agent', handover.ok && handover.data?.status === 'waiting_for_human', JSON.stringify(handover.data));

  const waitingList = await request('/api/admin/conversations?status=waiting_for_human', {
    token: verifyToken,
  });
  check(
    'Dashboard lists the human request in the queue',
    waitingList.data?.conversations?.some((conversation) => conversation.id === conversationId)
  );
  check(
    'Human request increments the waiting count',
    Number(waitingList.data?.counts?.human_requested) >= 1,
    String(waitingList.data?.counts?.human_requested)
  );

  const searchList = await request(
    `/api/admin/conversations?q=${encodeURIComponent(visitorId.slice(-8))}`,
    { token: verifyToken }
  );
  check(
    'Conversation search finds the visitor',
    searchList.data?.conversations?.some((conversation) => conversation.id === conversationId)
  );

  /* ----------------------- Handover: live events ------------------------- */
  const widgetLive = await openLive(
    `/api/widget/events?key=${encodeURIComponent(widgetKey)}&conversationId=${conversationId}&visitorId=${visitorId}`,
    { origin: ORIGIN }
  );
  check('Widget can open its live event stream', widgetLive.status === 200, String(widgetLive.status));
  const replayedHandover = await widgetLive.waitFor('handover.requested', 5000);
  check('Widget reconnects receive the buffered handover request', Boolean(replayedHandover));

  const takeoverMark = widgetLive.mark();
  const takeover = await request(`/api/admin/conversations/${conversationId}/takeover`, {
    method: 'POST',
    token: verifyToken,
  });
  check('Admin can take over the conversation', takeover.ok && takeover.data?.status === 'human_active');

  const takeoverEvent = await widgetLive.waitFor(
    'conversation.updated',
    8000,
    (event) => event.data?.status === 'human_active',
    takeoverMark
  );
  check(
    'Customer receives the human takeover status in real time',
    Boolean(takeoverEvent) && takeoverEvent.data?.status === 'human_active',
    JSON.stringify(takeoverEvent?.data)
  );

  /* ------------------------- Handover: messages -------------------------- */
  const humanText = 'Hi, this is the support team. We can help with your return.';
  const humanMark = widgetLive.mark();
  const humanSend = await request(`/api/admin/conversations/${conversationId}/messages`, {
    method: 'POST',
    token: verifyToken,
    body: { content: humanText, clientMessageId: `human-${Date.now()}` },
  });
  check('Admin can send a human reply', humanSend.status === 201, JSON.stringify(humanSend.data));

  const humanEvent = await widgetLive.waitFor(
    'message.created',
    8000,
    (event) => event.data?.message?.role === 'human',
    humanMark
  );
  check(
    'Customer receives the human reply in real time',
    Boolean(humanEvent) &&
      humanEvent.data?.message?.role === 'human' &&
      humanEvent.data?.message?.content === humanText,
    JSON.stringify(humanEvent?.data?.message || null)
  );

  const history = await request(
    `/api/widget/history?key=${encodeURIComponent(widgetKey)}&conversationId=${conversationId}&visitorId=${visitorId}`,
    { origin: ORIGIN }
  );
  check('Widget history contains the human reply', history.data?.messages?.some((message) => message.content === humanText));
  check('Widget history reports human mode', history.data?.status === 'human_active');

  const visitorWhileHuman = await readSse('/api/widget/messages', {
    origin: ORIGIN,
    body: {
      widgetKey,
      conversationId,
      visitorId,
      message: 'One more question about my order.',
      clientMessageId: `verify-human-${Date.now()}`,
    },
  });
  const modeEvent = visitorWhileHuman.events.find((event) => event.event === 'mode');
  check('Customer message is accepted in human mode', Boolean(modeEvent));
  check('AI does not reply while a human handles the conversation', tokensOf(visitorWhileHuman).trim().length === 0);

  transcript = await request(`/api/admin/conversations/${conversationId}`, { token: verifyToken });
  const afterHumanSend = conversationMessages(transcript);
  check(
    'Customer message is visible to the admin transcript',
    afterHumanSend.some((message) => message.content === 'One more question about my order.')
  );
  check(
    'No AI message was created during human mode',
    afterHumanSend.filter((message) => message.role === 'assistant').length === 1
  );

  /* -------------------------- Return to AI ------------------------------- */
  const releaseMark = widgetLive.mark();
  const release = await request(`/api/admin/conversations/${conversationId}/release`, {
    method: 'POST',
    token: verifyToken,
  });
  check('Admin can return control to the AI', release.ok && release.data?.status === 'ai_active');

  const releaseEvent = await widgetLive.waitFor(
    'conversation.updated',
    8000,
    (event) => event.data?.status === 'ai_active',
    releaseMark
  );
  check(
    'Customer is told that AI control is restored',
    Boolean(releaseEvent) && releaseEvent.data?.status === 'ai_active',
    JSON.stringify(releaseEvent?.data || null)
  );
  widgetLive.close();

  const afterRelease = await request(`/api/admin/conversations/${conversationId}`, {
    token: verifyToken,
  });
  check(
    'Returning to AI keeps the full history',
    conversationMessages(afterRelease).some((message) => message.content === humanText) &&
      conversationMessages(afterRelease).length === afterHumanSend.length
  );

  const aiAgain = await readSse('/api/widget/messages', {
    origin: ORIGIN,
    body: {
      widgetKey,
      conversationId,
      visitorId,
      message: 'Can you confirm the return window again?',
      clientMessageId: `verify-ai-again-${Date.now()}`,
    },
  });
  check('AI answers again after control is restored', doneEvent(aiAgain)?.answered === true, tokensOf(aiAgain).slice(0, 200));

  /* ------------------------------ Statistics ----------------------------- */
  const stats = await request('/api/admin/stats', { token: verifyToken });
  check('Dashboard returns real statistics', stats.ok && Number(stats.data?.stats?.total_conversations) >= 1);
  check(
    'Statistics count the customer messages',
    Number(stats.data?.stats?.customer_messages) >= 3,
    String(stats.data?.stats?.customer_messages)
  );
  check(
    'Statistics count AI messages',
    Number(stats.data?.stats?.ai_messages) >= 2,
    String(stats.data?.stats?.ai_messages)
  );
  check(
    'Statistics count human messages',
    Number(stats.data?.stats?.human_messages) >= 1,
    String(stats.data?.stats?.human_messages)
  );
  check(
    'Usage tracking records estimated cost and tokens',
    Array.isArray(stats.data?.recentConversations) &&
      Number(stats.data?.stats?.ai_tokens) > 0 &&
      Number(stats.data?.stats?.estimated_cost) >= 0
  );

  const analytics = await request('/api/admin/analytics', { token: verifyToken });
  check(
    'Analytics exposes daily usage and model breakdown',
    analytics.ok && Array.isArray(analytics.data?.daily) && Array.isArray(analytics.data?.byModel)
  );
  check(
    'Estimated cost is labelled as estimated',
    analytics.data?.usage && typeof analytics.data.usage.estimatedCost === 'number'
  );

  const transcriptChecks = await request(
    `/api/admin/conversations?q=${encodeURIComponent(visitorId.slice(-8))}&page=1&pageSize=5`,
    { token: verifyToken }
  );
  check(
    'Conversation list is paginated',
    transcriptChecks.data?.pagination?.pageSize === 5 && transcriptChecks.data.pagination.total >= 1
  );

  /* ------------------------------- Settings ------------------------------ */
  const updated = await request('/api/admin/settings', {
    method: 'PUT',
    token: verifyToken,
    body: {
      displayName: 'Verification Assistant',
      greeting: 'Hi from the verification workspace!',
      primaryColor: '#123456',
      launcherPosition: 'bottom-left',
      handoverEnabled: true,
      businessId: '00000000-0000-4000-8000-000000000001',
    },
  });
  check('Widget settings persist', updated.ok && updated.data?.settings?.displayName === 'Verification Assistant');
  check(
    'Business identity is not taken from the request body',
    updated.data?.settings?.widgetKey === widgetKey,
    updated.data?.settings?.widgetKey
  );

  const updatedConfig = await request(`/api/widget/config?key=${encodeURIComponent(widgetKey)}`, {
    origin: ORIGIN,
  });
  check(
    'Widget config reflects saved settings',
    updatedConfig.data?.displayName === 'Verification Assistant' &&
      updatedConfig.data?.primaryColor === '#123456' &&
      updatedConfig.data?.launcherPosition === 'bottom-left'
  );

  const addDomain = await request('/api/admin/settings/domains', {
    method: 'POST',
    token: verifyToken,
    body: { domain: 'https://second.asknovax.test' },
  });
  check('Admin can add an allowed domain', addDomain.status === 201);
  const addedDomainId = addDomain.data?.domain?.id;

  const badDomain = await request('/api/admin/settings/domains', {
    method: 'POST',
    token: verifyToken,
    body: { domain: 'not a domain' },
  });
  check('Invalid allowed domains are rejected', badDomain.status === 400);

  const secondConfig = await request(`/api/widget/config?key=${encodeURIComponent(widgetKey)}`, {
    origin: 'https://second.asknovax.test',
  });
  check('Newly allowed origin can load the widget', secondConfig.ok);

  const removeDomain = await request(`/api/admin/settings/domains/${addedDomainId}`, {
    method: 'DELETE',
    token: verifyToken,
  });
  check('Admin can remove an allowed domain', removeDomain.status === 204);
  const removedConfig = await request(`/api/widget/config?key=${encodeURIComponent(widgetKey)}`, {
    origin: 'https://second.asknovax.test',
  });
  check('Removed origin is rejected', removedConfig.status === 403);

  /* --------------------------- Tenant isolation -------------------------- */
  const demoConversations = await request('/api/admin/conversations?pageSize=1', { token: demoToken });
  let demoConversationId = demoConversations.data?.conversations?.[0]?.id;

  // A fresh database has no demo traffic yet. Create one conversation through
  // the public widget so the cross-tenant checks always have a target.
  if (!demoConversationId) {
    const demoHandover = await request('/api/widget/handover', {
      method: 'POST',
      origin: 'http://localhost:3000',
      body: { widgetKey: 'demo-widget-key', visitorId: 'verify-day3-demo-isolation' },
    });
    demoConversationId = demoHandover.data?.conversationId;
  }

  check(
    'Business A cannot read Business B conversations',
    demoConversationId
      ? (await request(`/api/admin/conversations/${demoConversationId}`, { token: verifyToken })).status === 404
      : false,
    demoConversationId ? '' : 'no demo conversation available'
  );

  check(
    'Business A cannot send messages into Business B conversations',
    demoConversationId
      ? (
          await request(`/api/admin/conversations/${demoConversationId}/messages`, {
            method: 'POST',
            token: verifyToken,
            body: { content: 'cross tenant attempt' },
          })
        ).status === 404
      : false
  );

  check(
    'Business A cannot take over Business B conversations',
    demoConversationId
      ? (await request(`/api/admin/conversations/${demoConversationId}/takeover`, {
          method: 'POST',
          token: verifyToken,
        })).status === 404
      : false
  );

  const demoFaq = await request('/api/admin/knowledge/faq', {
    method: 'POST',
    token: demoToken,
    body: { question: `Tenant probe ${Date.now()}?`, answer: 'Isolation probe answer.' },
  });
  const demoDocId = demoFaq.data?.document?.id;
  check(
    'Business A cannot delete Business B knowledge',
    demoDocId
      ? (await request(`/api/admin/knowledge/${demoDocId}`, { method: 'DELETE', token: verifyToken })).status === 404
      : false
  );
  check(
    'Business A cannot read Business B knowledge documents',
    demoDocId
      ? (await request(`/api/admin/knowledge/${demoDocId}`, { token: verifyToken })).status === 404
      : false
  );
  if (demoDocId) {
    await request(`/api/admin/knowledge/${demoDocId}`, { method: 'DELETE', token: demoToken });
  }

  check(
    'Widget visitors cannot access admin APIs',
    (await request('/api/admin/stats')).status === 401
  );
  check(
    'Widget visitors cannot access platform APIs',
    (await request('/api/platform/stats')).status === 401
  );

  const crossTenantConversation = await request(
    `/api/widget/history?key=${encodeURIComponent('demo-widget-key')}&conversationId=${conversationId}&visitorId=${visitorId}`,
    { origin: 'http://localhost:3000' }
  );
  check(
    'A widget key cannot read another business conversation',
    crossTenantConversation.status === 404
  );

  /* ---------------------------- Platform admin --------------------------- */
  const platformStats = await request('/api/platform/stats', { token: superToken });
  check(
    'Super admin sees platform-wide statistics',
    platformStats.ok && Number(platformStats.data?.businesses?.total) >= 2
  );
  check(
    'Platform statistics include usage and estimated costs',
    platformStats.data?.usage && Number(platformStats.data.usage.totalTokens) >= 0
  );

  const platformBusinesses = await request('/api/platform/businesses?pageSize=50', {
    token: superToken,
  });
  check(
    'Super admin can list businesses',
    platformBusinesses.ok && platformBusinesses.data?.businesses?.length >= 2
  );
  check(
    'Super admin can open a business detail',
    (await request(`/api/platform/businesses/${verifyBusinessId}`, { token: superToken })).ok
  );

  const platformUsers = await request('/api/platform/users?pageSize=10', { token: superToken });
  check('Super admin can list users', platformUsers.ok && Array.isArray(platformUsers.data?.users));
  const platformHealth = await request('/api/platform/health', { token: superToken });
  check('Super admin health endpoint is healthy', platformHealth.ok && platformHealth.data?.database?.ok);

  const suspend = await request(`/api/platform/businesses/${verifyBusinessId}/status`, {
    method: 'POST',
    token: superToken,
    body: { status: 'suspended', reason: 'Automated verification' },
  });
  check('Super admin can suspend a business', suspend.ok && suspend.data?.business?.status === 'suspended');

  const suspendedLogin = await request('/api/admin/login', {
    method: 'POST',
    body: { email: EMAIL, password: PASSWORD },
  });
  check('Suspended business admins cannot sign in', suspendedLogin.status === 403);

  const suspendedWidget = await request(`/api/widget/config?key=${encodeURIComponent(widgetKey)}`, {
    origin: ORIGIN,
  });
  check('Suspended business widget is blocked', suspendedWidget.status === 403);

  const reactivate = await request(`/api/platform/businesses/${verifyBusinessId}/status`, {
    method: 'POST',
    token: superToken,
    body: { status: 'active' },
  });
  check('Super admin can reactivate a business', reactivate.ok && reactivate.data?.business?.status === 'active');

  const audit = await request('/api/platform/audit?pageSize=10', { token: superToken });
  check(
    'Platform actions are audited',
    audit.ok && audit.data.activity.some((entry) => entry.action === 'business.status.suspended')
  );

  /* ------------------------------ Rate limit ----------------------------- */
  let sawRateLimit = false;
  for (let index = 0; index < 24; index += 1) {
    const response = await request('/api/widget/messages', {
      method: 'POST',
      origin: ORIGIN,
      body: {
        widgetKey: 'ratelimit-probe-key',
        message: 'probe',
        visitorId: 'ratelimit-probe',
      },
    });
    if (response.status === 429) {
      sawRateLimit = true;
      break;
    }
  }
  check('Widget message rate limiting returns 429', sawRateLimit);

  /* -------------------------------- Cleanup ------------------------------ */
  if (faqId) {
    const remove = await request(`/api/admin/knowledge/${faqId}`, {
      method: 'DELETE',
      token: verifyToken,
    });
    check('Admin can delete knowledge documents', remove.status === 204);
  }

  console.log(`\n${passed} checks passed, ${failures.length} failed.`);
  if (failures.length) {
    console.error('\nFailures:');
    failures.forEach((failure) => console.error(` - ${failure}`));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('\nVerification crashed:', error);
  process.exitCode = 1;
});
