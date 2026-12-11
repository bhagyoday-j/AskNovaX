import { query, withTransaction } from '../db.js';
import { conflict, notFound } from '../utils/httpError.js';
import { publish } from './events.js';

export const CONVERSATION_STATUSES = ['ai_active', 'waiting_for_human', 'human_active', 'closed'];

/** UI label mapping: the schema keeps its original four states. */
export function displayStatus(status) {
  if (status === 'waiting_for_human') return 'human_requested';
  if (status === 'closed') return 'resolved';
  return status;
}

function likePattern(value) {
  return `%${String(value).replace(/[\\%_]/g, '\\$&')}%`;
}

function conversationRow(row) {
  return {
    id: row.id,
    visitorId: row.visitor_id,
    status: row.status,
    displayStatus: displayStatus(row.status),
    mode: row.status === 'human_active' || row.status === 'waiting_for_human' ? 'human' : 'ai',
    assignedUserId: row.assigned_user_id,
    assignedEmail: row.assigned_email || null,
    unreadCount: row.admin_unread_count,
    humanRequestedAt: row.human_requested_at,
    resolvedAt: row.resolved_at,
    createdAt: row.created_at,
    lastMessageAt: row.last_message_at,
    lastMessage: row.last_content
      ? { role: row.last_role, content: row.last_content, createdAt: row.last_at }
      : null,
    messageCount: Number(row.message_count || 0),
  };
}

export function messageRow(row) {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    citations: Array.isArray(row.citations) ? row.citations : [],
    tokens: Number(row.tokens || 0),
    latencyMs: Number(row.latency_ms || 0),
    senderUserId: row.sender_user_id,
    senderEmail: row.sender_email || null,
    clientMessageId: row.client_message_id,
    metadata: row.metadata || {},
    createdAt: row.created_at,
  };
}

const LIST_FROM = `
  FROM conversations c
  LEFT JOIN users u ON u.id = c.assigned_user_id
  LEFT JOIN LATERAL (
    SELECT m.role, m.content, m.created_at
      FROM messages m
     WHERE m.conversation_id = c.id
     ORDER BY m.created_at DESC
     LIMIT 1
  ) last ON true
`;

function listFilters({ businessId, search, status, mode }) {
  const clauses = ['c.business_id = $1'];
  const params = [businessId];

  if (search) {
    params.push(likePattern(search));
    clauses.push(
      `(c.visitor_id ILIKE $${params.length} ESCAPE '\\'
        OR EXISTS (
          SELECT 1 FROM messages sm
           WHERE sm.conversation_id = c.id
             AND sm.business_id = c.business_id
             AND sm.content ILIKE $${params.length} ESCAPE '\\'
        ))`
    );
  }

  if (status) {
    params.push(status);
    clauses.push(`c.status = $${params.length}`);
  }

  if (mode === 'human') {
    clauses.push(
      `(c.status IN ('human_active', 'waiting_for_human')
        OR EXISTS (SELECT 1 FROM messages hm WHERE hm.conversation_id = c.id AND hm.role = 'human'))`
    );
  } else if (mode === 'ai') {
    clauses.push(
      `(c.status IN ('ai_active', 'closed')
        AND NOT EXISTS (SELECT 1 FROM messages hm WHERE hm.conversation_id = c.id AND hm.role = 'human'))`
    );
  }

  return { where: clauses.join(' AND '), params };
}

export async function listConversations({
  businessId,
  search = '',
  status = '',
  mode = '',
  page = 1,
  pageSize = 20,
}) {
  const filters = listFilters({ businessId, search, status, mode });
  const limit = pageSize;
  const offset = (page - 1) * pageSize;

  const [rows, count, statusCounts] = await Promise.all([
    query(
      `SELECT c.id, c.visitor_id, c.status, c.assigned_user_id, u.email AS assigned_email,
              c.admin_unread_count, c.human_requested_at, c.resolved_at,
              c.created_at, c.last_message_at,
              last.role AS last_role, last.content AS last_content, last.created_at AS last_at,
              (SELECT count(*)::int FROM messages m
                WHERE m.conversation_id = c.id AND m.business_id = c.business_id) AS message_count
         ${LIST_FROM}
        WHERE ${filters.where}
        ORDER BY c.last_message_at DESC, c.id
        LIMIT $${filters.params.length + 1} OFFSET $${filters.params.length + 2}`,
      [...filters.params, limit, offset]
    ),
    query(`SELECT count(*)::int AS total ${LIST_FROM} WHERE ${filters.where}`, filters.params),
    query(
      `SELECT status, count(*)::int AS count, COALESCE(sum(admin_unread_count), 0)::int AS unread
         FROM conversations
        WHERE business_id = $1
        GROUP BY status`,
      [businessId]
    ),
  ]);

  const counts = {
    all: 0,
    ai_active: 0,
    human_requested: 0,
    human_active: 0,
    resolved: 0,
    unread: 0,
  };
  for (const row of statusCounts.rows) {
    counts.all += row.count;
    counts.unread += row.unread;
    const key = displayStatus(row.status);
    counts[key] = row.count;
  }

  const total = count.rows[0]?.total || 0;
  return {
    conversations: rows.rows.map(conversationRow),
    counts,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function getConversation(businessId, conversationId) {
  const { rows } = await query(
    `SELECT c.*, u.email AS assigned_email
       FROM conversations c
       LEFT JOIN users u ON u.id = c.assigned_user_id
      WHERE c.id = $1 AND c.business_id = $2`,
    [conversationId, businessId]
  );
  if (!rows[0]) return null;

  const [messages, events, unanswered] = await Promise.all([
    query(
      `SELECT m.*, u.email AS sender_email
         FROM messages m
         LEFT JOIN users u ON u.id = m.sender_user_id
        WHERE m.conversation_id = $1 AND m.business_id = $2
        ORDER BY m.created_at, m.id`,
      [conversationId, businessId]
    ),
    query(
      `SELECT he.id, he.event, he.actor_user_id, u.email AS actor_email, he.created_at
         FROM handover_events he
         LEFT JOIN users u ON u.id = he.actor_user_id
        WHERE he.conversation_id = $1 AND he.business_id = $2
        ORDER BY he.created_at DESC
        LIMIT 50`,
      [conversationId, businessId]
    ),
    query(
      `SELECT id, question, created_at
         FROM unanswered_questions
        WHERE conversation_id = $1 AND business_id = $2
        ORDER BY created_at DESC
        LIMIT 20`,
      [conversationId, businessId]
    ),
  ]);

  return {
    conversation: conversationRow({ ...rows[0], message_count: messages.rowCount }),
    messages: messages.rows.map(messageRow),
    events: events.rows,
    unanswered: unanswered.rows,
  };
}

/** Most recent handover event, used to tell an explicit request from an escalation. */
export async function latestHandoverEvent({ businessId, conversationId }) {
  const { rows } = await query(
    `SELECT event
       FROM handover_events
      WHERE conversation_id = $1 AND business_id = $2
      ORDER BY created_at DESC, id DESC
      LIMIT 1`,
    [conversationId, businessId]
  );
  return rows[0]?.event || null;
}

/**
 * Hands a conversation back to the AI after it answered a question that had
 * been escalated. Only touches conversations still waiting for a human, so an
 * agent takeover is never overwritten.
 */
export async function resumeAiHandling({ businessId, conversationId }) {
  const { rowCount } = await query(
    `UPDATE conversations
        SET status = 'ai_active', human_requested_at = NULL, updated_at = now()
      WHERE id = $1 AND business_id = $2 AND status = 'waiting_for_human'`,
    [conversationId, businessId]
  );
  return rowCount > 0;
}

export async function createConversation({ businessId, visitorId }) {
  const { rows } = await query(
    `INSERT INTO conversations (business_id, visitor_id, last_message_at)
     VALUES ($1, $2, now())
     RETURNING id, business_id, visitor_id, status, assigned_user_id,
               admin_unread_count, human_requested_at, resolved_at, created_at, last_message_at`,
    [businessId, visitorId]
  );
  return rows[0];
}

/**
 * Stores a visitor message and returns the conversation state at that moment.
 * The row lock serializes concurrent requests for the same conversation so
 * status transitions and unread counters stay consistent.
 */
export async function recordVisitorMessage({
  businessId,
  conversationId,
  visitorId,
  content,
  clientMessageId = null,
}) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT id, visitor_id, status, assigned_user_id, human_requested_at, resolved_at
         FROM conversations
        WHERE id = $1 AND business_id = $2
        FOR UPDATE`,
      [conversationId, businessId]
    );
    const conversation = rows[0];
    if (!conversation) return { notFound: true };
    if (visitorId && conversation.visitor_id !== visitorId) return { forbidden: true };

    if (clientMessageId) {
      const existing = await client.query(
        `SELECT m.*, NULL::text AS sender_email
           FROM messages m
          WHERE m.conversation_id = $1 AND m.business_id = $2 AND m.client_message_id = $3`,
        [conversationId, businessId, clientMessageId]
      );
      if (existing.rows[0]) {
        return {
          conversation,
          message: messageRow(existing.rows[0]),
          duplicate: true,
        };
      }
    }

    let status = conversation.status;
    let reopened = false;
    if (status === 'closed') {
      status = 'ai_active';
      reopened = true;
      await client.query(
        `UPDATE conversations
            SET status = 'ai_active', resolved_at = NULL, assigned_user_id = NULL, updated_at = now()
          WHERE id = $1 AND business_id = $2`,
        [conversationId, businessId]
      );
    }

    const inserted = await client.query(
      `INSERT INTO messages (conversation_id, business_id, role, content, client_message_id)
       VALUES ($1, $2, 'visitor', $3, $4)
       RETURNING *`,
      [conversationId, businessId, content, clientMessageId]
    );

    const updated = await client.query(
      `UPDATE conversations
          SET last_message_at = now(),
              updated_at = now(),
              admin_unread_count = admin_unread_count + 1
        WHERE id = $1 AND business_id = $2
        RETURNING admin_unread_count`,
      [conversationId, businessId]
    );

    if (reopened) {
      await client.query(
        `INSERT INTO handover_events (conversation_id, business_id, event)
         VALUES ($1, $2, 'visitor_reopened')`,
        [conversationId, businessId]
      );
    }

    return {
      conversation: {
        ...conversation,
        status,
        admin_unread_count: updated.rows[0].admin_unread_count,
      },
      message: messageRow(inserted.rows[0]),
      reopened,
      duplicate: false,
    };
  });
}

export async function markConversationRead(businessId, conversationId) {
  const { rowCount } = await query(
    `UPDATE conversations
        SET admin_unread_count = 0
      WHERE id = $1 AND business_id = $2`,
    [conversationId, businessId]
  );
  return rowCount > 0;
}

async function lockConversation(client, businessId, conversationId) {
  const { rows } = await client.query(
    `SELECT * FROM conversations
      WHERE id = $1 AND business_id = $2
      FOR UPDATE`,
    [conversationId, businessId]
  );
  return rows[0] || null;
}

export async function takeoverConversation({ businessId, conversationId, userId }) {
  const result = await withTransaction(async (client) => {
    const conversation = await lockConversation(client, businessId, conversationId);
    if (!conversation) return null;

    const { rows } = await client.query(
      `UPDATE conversations
          SET status = 'human_active',
              assigned_user_id = $3,
              human_requested_at = COALESCE(human_requested_at, now()),
              resolved_at = NULL,
              updated_at = now()
        WHERE id = $1 AND business_id = $2
        RETURNING *`,
      [conversationId, businessId, userId]
    );

    await client.query(
      `INSERT INTO handover_events (conversation_id, business_id, actor_user_id, event)
       VALUES ($1, $2, $3, 'admin_takeover')`,
      [conversationId, businessId, userId]
    );

    return { conversation: rows[0], previousStatus: conversation.status };
  });

  if (result) {
    publish(businessId, 'conversation.updated', {
      conversationId,
      status: result.conversation.status,
      mode: 'human',
      assignedUserId: userId,
      previousStatus: result.previousStatus,
      reason: 'admin_takeover',
    });
    publish(businessId, 'handover.accepted', { conversationId, status: 'human_active' });
  }
  return result?.conversation || null;
}

export async function releaseConversation({ businessId, conversationId, userId }) {
  const result = await withTransaction(async (client) => {
    const conversation = await lockConversation(client, businessId, conversationId);
    if (!conversation) return null;

    const { rows } = await client.query(
      `UPDATE conversations
          SET status = 'ai_active',
              assigned_user_id = NULL,
              resolved_at = NULL,
              updated_at = now()
        WHERE id = $1 AND business_id = $2
        RETURNING *`,
      [conversationId, businessId]
    );

    await client.query(
      `INSERT INTO handover_events (conversation_id, business_id, actor_user_id, event)
       VALUES ($1, $2, $3, 'returned_to_ai')`,
      [conversationId, businessId, userId]
    );

    return rows[0];
  });

  if (result) {
    publish(businessId, 'conversation.updated', {
      conversationId,
      status: result.status,
      mode: 'ai',
      reason: 'returned_to_ai',
    });
  }
  return result;
}

export async function resolveConversation({ businessId, conversationId, userId }) {
  const result = await withTransaction(async (client) => {
    const conversation = await lockConversation(client, businessId, conversationId);
    if (!conversation) return null;

    const { rows } = await client.query(
      `UPDATE conversations
          SET status = 'closed', resolved_at = now(), updated_at = now(), admin_unread_count = 0
        WHERE id = $1 AND business_id = $2
        RETURNING *`,
      [conversationId, businessId]
    );

    await client.query(
      `INSERT INTO handover_events (conversation_id, business_id, actor_user_id, event)
       VALUES ($1, $2, $3, 'resolved')`,
      [conversationId, businessId, userId]
    );

    return rows[0];
  });

  if (result) {
    publish(businessId, 'conversation.updated', {
      conversationId,
      status: 'closed',
      mode: result.assigned_user_id ? 'human' : 'ai',
      reason: 'resolved',
    });
  }
  return result;
}

export async function reopenConversation({ businessId, conversationId, userId }) {
  const result = await withTransaction(async (client) => {
    const conversation = await lockConversation(client, businessId, conversationId);
    if (!conversation) return null;

    const { rows } = await client.query(
      `UPDATE conversations
          SET status = 'ai_active', resolved_at = NULL, admin_unread_count = 0, updated_at = now()
        WHERE id = $1 AND business_id = $2
        RETURNING *`,
      [conversationId, businessId]
    );

    await client.query(
      `INSERT INTO handover_events (conversation_id, business_id, actor_user_id, event)
       VALUES ($1, $2, $3, 'reopened')`,
      [conversationId, businessId, userId]
    );

    return rows[0];
  });

  if (result) {
    publish(businessId, 'conversation.updated', {
      conversationId,
      status: result.status,
      mode: 'ai',
      reason: 'reopened',
    });
  }
  return result;
}

/**
 * Sends a human agent reply. Sending implicitly takes over an AI-owned
 * conversation so an agent can never type into a conversation that the AI
 * still controls.
 */
export async function addHumanMessage({
  businessId,
  conversationId,
  userId,
  content,
  clientMessageId = null,
}) {
  const result = await withTransaction(async (client) => {
    const conversation = await lockConversation(client, businessId, conversationId);
    if (!conversation) return { notFound: true };
    if (conversation.status === 'closed') {
      throw conflict('This conversation is resolved. Reopen it before replying.', 'CONVERSATION_CLOSED');
    }

    let status = conversation.status;
    if (status !== 'human_active') {
      status = 'human_active';
      await client.query(
        `UPDATE conversations
            SET status = 'human_active',
                assigned_user_id = $3,
                human_requested_at = COALESCE(human_requested_at, now()),
                resolved_at = NULL,
                updated_at = now()
          WHERE id = $1 AND business_id = $2`,
        [conversationId, businessId, userId]
      );
      await client.query(
        `INSERT INTO handover_events (conversation_id, business_id, actor_user_id, event)
         VALUES ($1, $2, $3, 'admin_replied_and_took_over')`,
        [conversationId, businessId, userId]
      );
    }

    if (clientMessageId) {
      const existing = await client.query(
        `SELECT m.*, u.email AS sender_email
           FROM messages m
           LEFT JOIN users u ON u.id = m.sender_user_id
          WHERE m.conversation_id = $1 AND m.business_id = $2 AND m.client_message_id = $3`,
        [conversationId, businessId, clientMessageId]
      );
      if (existing.rows[0]) {
        return { message: messageRow(existing.rows[0]), duplicate: true, status };
      }
    }

    const inserted = await client.query(
      `INSERT INTO messages
         (conversation_id, business_id, role, content, sender_user_id, client_message_id)
       VALUES ($1, $2, 'human', $3, $4, $5)
       RETURNING *`,
      [conversationId, businessId, content, userId, clientMessageId]
    );

    await client.query(
      `UPDATE conversations
          SET last_message_at = now(), updated_at = now(), admin_unread_count = 0
        WHERE id = $1 AND business_id = $2`,
      [conversationId, businessId]
    );

    const sender = await client.query('SELECT email FROM users WHERE id = $1', [userId]);

    return {
      message: messageRow({ ...inserted.rows[0], sender_email: sender.rows[0]?.email || null }),
      duplicate: false,
      status,
    };
  });

  if (result.notFound) return result;

  if (!result.duplicate) {
    publish(businessId, 'message.created', {
      conversationId,
      status: result.status,
      mode: 'human',
      message: result.message,
    });
  }
  return result;
}

export async function getDashboardStats(businessId) {
  const [stats, recent, unanswered] = await Promise.all([
    query(
      `SELECT
         (SELECT count(*)::int FROM conversations WHERE business_id = $1) AS total_conversations,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND status <> 'closed') AS active_conversations,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND status = 'ai_active') AS ai_active_conversations,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND status = 'waiting_for_human') AS waiting_for_human,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND status = 'human_active') AS human_active_conversations,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND status = 'closed') AS resolved_conversations,
         (SELECT count(*)::int FROM conversations c
            WHERE c.business_id = $1
              AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'human')) AS ai_handled_conversations,
         (SELECT count(*)::int FROM conversations c
            WHERE c.business_id = $1
              AND (c.status IN ('human_active', 'waiting_for_human')
                   OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'human'))) AS human_handled_conversations,
         (SELECT count(*)::int FROM messages WHERE business_id = $1 AND role = 'visitor') AS customer_messages,
         (SELECT count(*)::int FROM messages WHERE business_id = $1 AND role = 'assistant') AS ai_messages,
         (SELECT count(*)::int FROM messages WHERE business_id = $1 AND role = 'human') AS human_messages,
         (SELECT count(*)::int FROM messages WHERE business_id = $1 AND created_at >= current_date) AS messages_today,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND created_at >= current_date) AS conversations_today,
         (SELECT count(*)::int FROM unanswered_questions WHERE business_id = $1) AS unanswered_questions,
         (SELECT count(*)::int FROM unanswered_questions WHERE business_id = $1 AND created_at >= current_date) AS unanswered_today,
         (SELECT COALESCE(sum(total_tokens), 0)::int FROM usage_logs WHERE business_id = $1 AND type = 'chat') AS ai_tokens,
         (SELECT COALESCE(sum(cost), 0)::float FROM usage_logs WHERE business_id = $1) AS estimated_cost,
         (SELECT count(*)::int FROM messages WHERE business_id = $1 AND role = 'visitor' AND created_at >= current_date) AS customer_messages_today`,
      [businessId]
    ),
    listConversations({ businessId, page: 1, pageSize: 6 }),
    query(
      `SELECT uq.id, uq.question, uq.created_at, uq.conversation_id, c.visitor_id, c.status
         FROM unanswered_questions uq
         JOIN conversations c ON c.id = uq.conversation_id AND c.business_id = uq.business_id
        WHERE uq.business_id = $1
        ORDER BY uq.created_at DESC
        LIMIT 6`,
      [businessId]
    ),
  ]);

  return {
    stats: stats.rows[0],
    recentConversations: recent.conversations,
    unanswered: unanswered.rows,
  };
}
