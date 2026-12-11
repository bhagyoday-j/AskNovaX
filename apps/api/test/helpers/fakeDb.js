import { randomUUID } from 'node:crypto';

/**
 * Minimal in-memory stand-in for `src/db.js`. Each test file replaces the real
 * pool with one of these through `mock.module`, so route and service tests run
 * without PostgreSQL. Every SQL shape the widget and admin flows use is handled
 * here; anything unexpected throws so a new query cannot silently pass.
 */

const now = () => new Date().toISOString();
const rows = (list) => ({ rows: list, rowCount: list.length });
const one = (row) => ({ rows: row ? [row] : [], rowCount: row ? 1 : 0 });

function makeMessage({
  role,
  content,
  citations = [],
  tokens = 0,
  latencyMs = 0,
  clientMessageId = null,
  senderUserId = null,
}) {
  return {
    id: randomUUID(),
    role,
    content,
    citations,
    tokens,
    latency_ms: latencyMs,
    sender_user_id: senderUserId,
    client_message_id: clientMessageId,
    metadata: {},
    created_at: now(),
  };
}

function domainRow(entry, businessId) {
  if (typeof entry === 'string') {
    return { id: randomUUID(), business_id: businessId, domain: entry, created_at: now() };
  }
  return { business_name: undefined, ...entry };
}

export function createFakeDb(seed = {}) {
  const state = {
    widget: seed.widget || null,
    domains: seed.domains || [],
    chunks: seed.chunks || [],
    members: seed.members || [],
    conversations: new Map(),
    messages: [],
    handoverEvents: [],
    unanswered: [],
    usage: [],
  };

  function addMember(member) {
    const row = {
      user_id: member.user_id || randomUUID(),
      email: member.email || 'admin@acme.test',
      name: member.name || 'Admin',
      user_status: member.user_status || 'active',
      business_id: member.business_id || state.widget?.business_id || 'business-1',
      business_name: member.business_name || state.widget?.name || 'Acme Store',
      business_status: member.business_status || 'active',
    };
    state.members.push(row);
    return row;
  }

  if (!state.members.length) addMember({});

  function domainsFor(businessId) {
    return state.domains
      .map((entry) => domainRow(entry, businessId))
      .filter((entry) => !entry.business_id || entry.business_id === businessId);
  }

  function conversationsFor(businessId) {
    return [...state.conversations.values()].filter(
      (conversation) => conversation.business_id === businessId
    );
  }

  function addConversation({ businessId, visitorId, status = 'ai_active' }) {
    const row = {
      id: randomUUID(),
      business_id: businessId,
      visitor_id: visitorId,
      status,
      assigned_user_id: null,
      admin_unread_count: 0,
      human_requested_at: null,
      resolved_at: null,
      created_at: now(),
      updated_at: now(),
      last_message_at: now(),
    };
    state.conversations.set(row.id, row);
    return row;
  }

  function addDomain(businessId, domain) {
    const row = domainRow(domain, businessId);
    state.domains.push(row);
    return row;
  }

  function lastMessageFor(conversationId) {
    return state.messages
      .filter((message) => message.conversation_id === conversationId)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .at(-1);
  }

  function listRow(conversation) {
    const last = lastMessageFor(conversation.id);
    return {
      ...conversation,
      last_role: last?.role || null,
      last_content: last?.content || null,
      last_at: last?.created_at || null,
      message_count: state.messages.filter(
        (message) => message.conversation_id === conversation.id
      ).length,
    };
  }

  function filterConversations(text, params) {
    const businessId = params[0];
    let list = conversationsFor(businessId);
    const humanConversations = new Set(
      state.messages.filter((message) => message.role === 'human').map((message) => message.conversation_id)
    );

    const statusParam = text.match(/c\.status = \$(\d+)/);
    if (statusParam) {
      const value = params[Number(statusParam[1]) - 1];
      list = list.filter((conversation) => conversation.status === value);
    }

    if (/c\.status IN \('human_active', 'waiting_for_human'\)/.test(text)) {
      list = list.filter(
        (conversation) =>
          ['human_active', 'waiting_for_human'].includes(conversation.status) ||
          humanConversations.has(conversation.id)
      );
    } else if (/c\.status IN \('ai_active', 'closed'\)/.test(text)) {
      list = list.filter(
        (conversation) =>
          ['ai_active', 'closed'].includes(conversation.status) &&
          !humanConversations.has(conversation.id)
      );
    }

    const searchParam = text.match(/c\.visitor_id ILIKE \$(\d+)/);
    if (searchParam) {
      const needle = String(params[Number(searchParam[1]) - 1])
        .replace(/%/g, '')
        .toLowerCase();
      list = list.filter((conversation) => {
        const inVisitor = conversation.visitor_id.toLowerCase().includes(needle);
        const inMessages = state.messages.some(
          (message) =>
            message.conversation_id === conversation.id &&
            String(message.content).toLowerCase().includes(needle)
        );
        return inVisitor || inMessages;
      });
    }

    list.sort((a, b) => String(b.last_message_at).localeCompare(String(a.last_message_at)));
    return list;
  }

  function handle(sql, params = []) {
    const text = String(sql).replace(/\s+/g, ' ').trim();

    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(text)) return rows([]);

    /* ------------------------------ auth ---------------------------------- */

    if (/FROM users u JOIN business_members bm/.test(text)) {
      return one(
        state.members.find(
          (member) => member.user_id === params[0] && member.business_id === params[1]
        ) || null
      );
    }

    if (/SELECT email FROM users WHERE id = \$1/.test(text)) {
      const member = state.members.find((entry) => entry.user_id === params[0]);
      return one(member ? { email: member.email } : null);
    }

    /* ---------------------------- widget settings ------------------------- */

    if (/FROM widget_configs wc/.test(text)) {
      if (/WHERE wc\.business_id = \$1/.test(text)) {
        const widget = state.widget;
        return one(
          widget && widget.business_id === params[0]
            ? { ...widget, business_name: widget.name }
            : null
        );
      }
      return one(state.widget && state.widget.widget_key === params[0] ? state.widget : null);
    }

    if (/DELETE FROM allowed_domains WHERE business_id = \$1/.test(text)) {
      const before = state.domains.length;
      state.domains = state.domains.filter((entry) => {
        const row = domainRow(entry, params[0]);
        return row.business_id !== params[0];
      });
      return { rows: [], rowCount: before - state.domains.length };
    }

    if (/DELETE FROM allowed_domains WHERE id = \$1 AND business_id = \$2/.test(text)) {
      const before = state.domains.length;
      state.domains = state.domains.filter((entry, index) => {
        const row = domainRow(entry, params[1]);
        return !(row.id === params[0] && (!row.business_id || row.business_id === params[1]));
      });
      return { rows: [], rowCount: before - state.domains.length };
    }

    if (/SELECT count\(\*\)::int AS count FROM allowed_domains/.test(text)) {
      return one({ count: domainsFor(params[0]).length });
    }

    if (/INSERT INTO allowed_domains/.test(text)) {
      const existing = domainsFor(params[0]).find((entry) => entry.domain === params[1]);
      if (existing) {
        if (/DO NOTHING/.test(text)) return rows([]);
        return one(existing);
      }
      const row = { id: randomUUID(), business_id: params[0], domain: params[1], created_at: now() };
      state.domains.push(row);
      return one(row);
    }

    if (/SELECT id, domain, created_at FROM allowed_domains/.test(text)) {
      return rows(domainsFor(params[0]));
    }

    if (/SELECT domain FROM allowed_domains/.test(text)) {
      return rows(domainsFor(params[0]).map((entry) => ({ domain: entry.domain })));
    }

    if (/UPDATE widget_configs/.test(text)) {
      if (state.widget && state.widget.business_id === params[0]) {
        if (params[1] !== null) state.widget.display_name = params[1];
        if (params[2] !== null) state.widget.greeting = params[2];
        state.widget.appearance = {
          ...(state.widget.appearance || {}),
          primaryColor: params[3] ?? params[6],
        };
        if (params[4] !== null) state.widget.launcher_position = params[4];
        if (params[5] !== null) state.widget.handover_enabled = params[5];
      }
      return { rows: [], rowCount: 1 };
    }

    /* ------------------------------ knowledge ----------------------------- */

    if (/FROM document_chunks c/.test(text)) {
      const limit = Number(params[2]) || state.chunks.length;
      return rows(state.chunks.slice(0, limit));
    }

    if (/FROM document_chunks/.test(text) || /FROM documents/.test(text)) {
      return one({ documents: 0, ready_documents: 0, chunks: 0 });
    }

    /* ---------------------------- conversations --------------------------- */

    if (/INSERT INTO conversations \(business_id, visitor_id, last_message_at\)/.test(text)) {
      return one(addConversation({ businessId: params[0], visitorId: params[1] }));
    }

    if (/SELECT c\.id, c\.visitor_id, c\.status/.test(text)) {
      const filtered = filterConversations(text, params);
      const limit = Number(params[params.length - 2]) || filtered.length;
      const offset = Number(params[params.length - 1]) || 0;
      return rows(filtered.slice(offset, offset + limit).map(listRow));
    }

    if (/^SELECT count\(\*\)::int AS total/.test(text)) {
      return one({ total: filterConversations(text, params).length });
    }

    if (/^SELECT status, count\(\*\)::int AS count/.test(text)) {
      const counts = new Map();
      for (const conversation of conversationsFor(params[0])) {
        const current = counts.get(conversation.status) || { status: conversation.status, count: 0, unread: 0 };
        current.count += 1;
        current.unread += conversation.admin_unread_count;
        counts.set(conversation.status, current);
      }
      return rows([...counts.values()]);
    }

    if (/SET status = CASE WHEN status = 'ai_active' THEN 'waiting_for_human'/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation || !['ai_active', 'waiting_for_human'].includes(conversation.status)) {
        return rows([]);
      }
      if (conversation.status === 'ai_active') conversation.status = 'waiting_for_human';
      conversation.human_requested_at ||= now();
      conversation.updated_at = now();
      return one({ status: conversation.status, human_requested_at: conversation.human_requested_at });
    }

    if (/INSERT INTO handover_events/.test(text)) {
      const withActor = text.match(/VALUES \(\$1, \$2, \$3, '([a-z_]+)'\)/);
      const literal = text.match(/VALUES \(\$1, \$2, '([a-z_]+)'\)/);
      state.handoverEvents.push({
        id: randomUUID(),
        conversation_id: params[0],
        business_id: params[1],
        event: withActor ? withActor[1] : literal ? literal[1] : params[2],
        actor_user_id: withActor ? params[2] : params[3] || null,
        created_at: now(),
      });
      return rows([]);
    }

    if (/INSERT INTO unanswered_questions/.test(text)) {
      state.unanswered.push({
        business_id: params[0],
        conversation_id: params[1],
        question: params[2],
        created_at: now(),
      });
      return rows([]);
    }

    if (/INSERT INTO usage_logs/.test(text)) {
      state.usage.push({
        business_id: params[0],
        total_tokens: params[2],
        model: params[3],
        prompt_tokens: params[4],
        completion_tokens: params[5],
        conversation_id: params[9],
        message_id: params[10],
      });
      return { rows: [], rowCount: 1 };
    }

    if (/INSERT INTO messages \(conversation_id, business_id, role, content, client_message_id\)/.test(text)) {
      const message = makeMessage({ role: 'visitor', content: params[2], clientMessageId: params[3] });
      message.conversation_id = params[0];
      message.business_id = params[1];
      state.messages.push(message);
      return one(message);
    }

    if (/INSERT INTO messages \(conversation_id, business_id, role, content, citations, tokens, latency_ms\)/.test(text)) {
      const message = makeMessage({
        role: 'assistant',
        content: params[2],
        citations: params[3] ? JSON.parse(params[3]) : [],
        tokens: params[4],
        latencyMs: params[5],
      });
      message.conversation_id = params[0];
      message.business_id = params[1];
      state.messages.push(message);
      return one(message);
    }

    if (/INSERT INTO messages \(conversation_id, business_id, role, content, sender_user_id, client_message_id\)/.test(text)) {
      const message = makeMessage({
        role: 'human',
        content: params[2],
        senderUserId: params[3],
        clientMessageId: params[4],
      });
      message.conversation_id = params[0];
      message.business_id = params[1];
      state.messages.push(message);
      return one(message);
    }

    if (/SELECT id, visitor_id, status, assigned_user_id, human_requested_at, resolved_at FROM conversations/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      return one(conversation && conversation.business_id === params[1] ? conversation : null);
    }

    if (/client_message_id = \$3/.test(text)) {
      const message = state.messages.find(
        (item) =>
          item.conversation_id === params[0] &&
          item.business_id === params[1] &&
          item.client_message_id === params[2]
      );
      return one(message || null);
    }

    if (/AND role = 'assistant' AND created_at >= \$3/.test(text)) {
      const message = state.messages.find(
        (item) =>
          item.conversation_id === params[0] &&
          item.business_id === params[1] &&
          item.role === 'assistant' &&
          item.created_at >= params[2]
      );
      return one(message || null);
    }

    if (/SET status = 'human_active'/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation) return rows([]);
      conversation.status = 'human_active';
      conversation.assigned_user_id = params[2];
      conversation.human_requested_at ||= now();
      conversation.resolved_at = null;
      conversation.updated_at = now();
      return one(conversation);
    }

    if (/SET status = 'closed'/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation) return rows([]);
      conversation.status = 'closed';
      conversation.resolved_at = now();
      conversation.updated_at = now();
      conversation.admin_unread_count = 0;
      return one(conversation);
    }

    if (/SET status = 'ai_active', resolved_at = NULL, admin_unread_count = 0/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation) return rows([]);
      conversation.status = 'ai_active';
      conversation.resolved_at = null;
      conversation.admin_unread_count = 0;
      conversation.updated_at = now();
      return one(conversation);
    }

    if (/SET status = 'ai_active', human_requested_at = NULL/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation || conversation.business_id !== params[1]) {
        return { rows: [], rowCount: 0 };
      }
      if (conversation.status !== 'waiting_for_human') return { rows: [], rowCount: 0 };
      conversation.status = 'ai_active';
      conversation.human_requested_at = null;
      conversation.updated_at = now();
      return { rows: [], rowCount: 1 };
    }

    if (/SET status = 'ai_active', assigned_user_id = NULL/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation) return rows([]);
      conversation.status = 'ai_active';
      conversation.assigned_user_id = null;
      conversation.resolved_at = null;
      conversation.updated_at = now();
      return one(conversation);
    }

    if (/SET status = 'ai_active', resolved_at = NULL, assigned_user_id = NULL/.test(text)) {
      return { rows: [], rowCount: 1 };
    }

    if (/admin_unread_count = admin_unread_count \+ 1/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation) return rows([]);
      conversation.last_message_at = now();
      conversation.updated_at = now();
      conversation.admin_unread_count += 1;
      return one({ admin_unread_count: conversation.admin_unread_count });
    }

    if (/UPDATE conversations SET last_message_at = now\(\), updated_at = now\(\), admin_unread_count = 0/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation) return rows([]);
      conversation.last_message_at = now();
      conversation.updated_at = now();
      conversation.admin_unread_count = 0;
      return { rows: [], rowCount: 1 };
    }

    if (/UPDATE conversations SET admin_unread_count = 0/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation) return { rows: [], rowCount: 0 };
      conversation.admin_unread_count = 0;
      return { rows: [], rowCount: 1 };
    }

    if (/SELECT \* FROM conversations WHERE id = \$1 AND business_id = \$2/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      return one(conversation && conversation.business_id === params[1] ? conversation : null);
    }

    if (/SELECT c\.\*, u\.email AS assigned_email FROM conversations c/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      if (!conversation || conversation.business_id !== params[1]) return one(null);
      const member = state.members.find((entry) => entry.user_id === conversation.assigned_user_id);
      return one({ ...conversation, assigned_email: member?.email || null });
    }

    if (/SELECT status FROM conversations WHERE id = \$1 AND business_id = \$2/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      return one(conversation && conversation.business_id === params[1] ? { status: conversation.status } : null);
    }

    if (/FROM conversations WHERE id = \$1 AND business_id = \$2/.test(text)) {
      const conversation = state.conversations.get(params[0]);
      return one(conversation && conversation.business_id === params[1] ? conversation : null);
    }

    if (/FROM messages m LEFT JOIN users u/.test(text)) {
      const memberByUser = new Map(state.members.map((member) => [member.user_id, member.email]));
      return rows(
        state.messages
          .filter(
            (message) =>
              message.conversation_id === params[0] && message.business_id === params[1]
          )
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
          .map((message) => ({
            ...message,
            sender_email: memberByUser.get(message.sender_user_id) || null,
          }))
      );
    }

    if (/SELECT event FROM handover_events/.test(text)) {
      const latest = state.handoverEvents
        .filter(
          (event) => event.conversation_id === params[0] && event.business_id === params[1]
        )
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .at(-1);
      return one(latest ? { event: latest.event } : null);
    }

    if (/FROM handover_events he/.test(text)) {
      return rows(
        state.handoverEvents
          .filter(
            (event) => event.conversation_id === params[0] && event.business_id === params[1]
          )
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      );
    }

    if (/FROM unanswered_questions/.test(text)) {
      return rows(
        state.unanswered
          .filter(
            (entry) =>
              entry.conversation_id === params[0] && entry.business_id === params[1]
          )
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      );
    }

    throw new Error(`fakeDb: unexpected SQL: ${text}`);
  }

  return {
    state,
    addConversation,
    addDomain,
    addMember,
    query: async (sql, params) => handle(sql, params),
    withTransaction: async (run) => run({ query: async (sql, params) => handle(sql, params) }),
  };
}
