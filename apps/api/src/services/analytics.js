import { query } from '../db.js';
import { usageRates } from './usage.js';

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundCost(value) {
  return Math.round(numeric(value) * 1_000_000) / 1_000_000;
}

async function usageSummary(where, params) {
  const { rows } = await query(
    `SELECT
       COALESCE(sum(prompt_tokens), 0)::int AS prompt_tokens,
       COALESCE(sum(completion_tokens), 0)::int AS completion_tokens,
       COALESCE(sum(total_tokens), 0)::int AS total_tokens,
       COALESCE(sum(cost), 0)::float AS estimated_cost,
       count(*) FILTER (WHERE type = 'chat')::int AS ai_requests,
       count(*) FILTER (WHERE type = 'embedding')::int AS embedding_requests,
       count(*) FILTER (WHERE created_at >= current_date)::int AS requests_today,
       COALESCE(sum(cost) FILTER (WHERE created_at >= current_date), 0)::float AS cost_today
     FROM usage_logs
     WHERE ${where}`,
    params
  );
  const row = rows[0] || {};
  return {
    promptTokens: row.prompt_tokens || 0,
    completionTokens: row.completion_tokens || 0,
    totalTokens: row.total_tokens || 0,
    estimatedCost: roundCost(row.estimated_cost),
    costToday: roundCost(row.cost_today),
    aiRequests: row.ai_requests || 0,
    embeddingRequests: row.embedding_requests || 0,
    requestsToday: row.requests_today || 0,
  };
}

async function dailySeries({ businessId = null, days = 14 }) {
  const params = [days];
  let usageScope = '';
  let messageScope = '';
  if (businessId) {
    params.push(businessId);
    usageScope = 'AND business_id = $2';
    messageScope = 'AND business_id = $2';
  }

  const { rows } = await query(
    `WITH days AS (
       SELECT generate_series(current_date - ($1::int - 1), current_date, '1 day')::date AS day
     ),
     usage AS (
       SELECT created_at::date AS day,
              sum(total_tokens)::int AS tokens,
              sum(cost)::float AS cost,
              count(*) FILTER (WHERE type = 'chat')::int AS ai_requests
         FROM usage_logs
        WHERE created_at >= current_date - ($1::int - 1)
        ${usageScope}
        GROUP BY 1
     ),
     messages AS (
       SELECT created_at::date AS day,
              count(*) FILTER (WHERE role = 'visitor')::int AS customer_messages,
              count(*) FILTER (WHERE role = 'assistant')::int AS ai_messages,
              count(*) FILTER (WHERE role = 'human')::int AS human_messages
         FROM messages
        WHERE created_at >= current_date - ($1::int - 1)
        ${messageScope}
        GROUP BY 1
     )
     SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
            COALESCE(u.tokens, 0) AS tokens,
            COALESCE(u.cost, 0) AS cost,
            COALESCE(u.ai_requests, 0) AS ai_requests,
            COALESCE(m.customer_messages, 0) AS customer_messages,
            COALESCE(m.ai_messages, 0) AS ai_messages,
            COALESCE(m.human_messages, 0) AS human_messages
       FROM days d
       LEFT JOIN usage u ON u.day = d.day
       LEFT JOIN messages m ON m.day = d.day
      ORDER BY d.day`,
    params
  );

  return rows.map((row) => ({
    ...row,
    tokens: numeric(row.tokens),
    cost: roundCost(row.cost),
    ai_requests: numeric(row.ai_requests),
    customer_messages: numeric(row.customer_messages),
    ai_messages: numeric(row.ai_messages),
    human_messages: numeric(row.human_messages),
  }));
}

export async function businessAnalytics(businessId) {
  const [messages, conversations, usage, byModel, series, unanswered] = await Promise.all([
    query(
      `SELECT
         count(*) FILTER (WHERE role = 'visitor')::int AS customer_messages,
         count(*) FILTER (WHERE role = 'assistant')::int AS ai_responses,
         count(*) FILTER (WHERE role = 'human')::int AS human_responses,
         count(*)::int AS total_messages
       FROM messages WHERE business_id = $1`,
      [businessId]
    ),
    query(
      `SELECT
         count(*)::int AS total_conversations,
         count(*) FILTER (WHERE status <> 'closed')::int AS active_conversations,
         count(*) FILTER (WHERE status = 'human_active')::int AS human_handled,
         count(*) FILTER (WHERE status = 'waiting_for_human')::int AS waiting_for_human,
         count(*)::int AS all_conversations
       FROM conversations WHERE business_id = $1`,
      [businessId]
    ),
    usageSummary('business_id = $1', [businessId]),
    query(
      `SELECT COALESCE(model, 'unknown') AS model,
              count(*) FILTER (WHERE type = 'chat')::int AS requests,
              COALESCE(sum(total_tokens), 0)::int AS tokens,
              COALESCE(sum(cost), 0)::float AS cost
         FROM usage_logs
        WHERE business_id = $1
        GROUP BY 1
        ORDER BY requests DESC`,
      [businessId]
    ),
    dailySeries({ businessId, days: 14 }),
    query(
      'SELECT count(*)::int AS count FROM unanswered_questions WHERE business_id = $1',
      [businessId]
    ),
  ]);

  return {
    totals: {
      ...messages.rows[0],
      ...conversations.rows[0],
      unanswered: numeric(unanswered.rows[0]?.count),
      estimatedCost: usage.estimatedCost,
      costToday: usage.costToday,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      aiRequests: usage.aiRequests,
      embeddingRequests: usage.embeddingRequests,
    },
    usage,
    byModel: byModel.rows.map((row) => ({
      ...row,
      cost: roundCost(row.cost),
      requests: numeric(row.requests),
      tokens: numeric(row.tokens),
    })),
    daily: series,
    rates: usageRates(),
  };
}

export async function platformStats() {
  const [
    businesses,
    users,
    conversations,
    messages,
    usage,
    series,
    recentBusinesses,
    audit,
    topBusinesses,
  ] = await Promise.all([
    query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE status = 'active')::int AS active,
              count(*) FILTER (WHERE status = 'inactive')::int AS inactive,
              count(*) FILTER (WHERE status = 'suspended')::int AS suspended,
              count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS new_last_7_days
         FROM businesses`
    ),
    query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE platform_role = 'super_admin')::int AS super_admins,
              count(*) FILTER (WHERE platform_role IS NULL)::int AS business_users,
              count(*) FILTER (WHERE status = 'disabled')::int AS disabled
         FROM users`
    ),
    query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE status <> 'closed')::int AS active,
              count(*) FILTER (WHERE status = 'waiting_for_human')::int AS waiting_for_human,
              count(*) FILTER (WHERE status = 'human_active')::int AS human_active,
              count(*) FILTER (WHERE created_at >= current_date)::int AS today
         FROM conversations`
    ),
    query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE role = 'visitor')::int AS customer_messages,
              count(*) FILTER (WHERE role = 'assistant')::int AS ai_responses,
              count(*) FILTER (WHERE role = 'human')::int AS human_responses,
              count(*) FILTER (WHERE created_at >= current_date)::int AS today
         FROM messages`
    ),
    usageSummary('true', []),
    dailySeries({ days: 14 }),
    query(
      `SELECT b.id, b.name, b.status, b.created_at,
              (SELECT count(*)::int FROM conversations c WHERE c.business_id = b.id) AS conversations,
              (SELECT count(*)::int FROM users u
                 JOIN business_members bm ON bm.user_id = u.id
                WHERE bm.business_id = b.id) AS users
         FROM businesses b
        ORDER BY b.created_at DESC
        LIMIT 5`
    ),
    query(
      `SELECT pal.id, pal.action, pal.metadata, pal.created_at,
              u.email AS actor_email, b.name AS business_name
         FROM platform_audit_logs pal
         LEFT JOIN users u ON u.id = pal.actor_user_id
         LEFT JOIN businesses b ON b.id = pal.business_id
        ORDER BY pal.created_at DESC
        LIMIT 12`
    ),
    query(
      `SELECT b.id, b.name,
              COALESCE(sum(ul.total_tokens), 0)::int AS tokens,
              COALESCE(sum(ul.cost), 0)::float AS cost,
              count(ul.id)::int AS requests
         FROM businesses b
         LEFT JOIN usage_logs ul ON ul.business_id = b.id
        GROUP BY b.id, b.name
        ORDER BY cost DESC, tokens DESC
        LIMIT 5`
    ),
  ]);

  return {
    businesses: businesses.rows[0],
    users: users.rows[0],
    conversations: conversations.rows[0],
    messages: messages.rows[0],
    usage,
    daily: series,
    recentBusinesses: recentBusinesses.rows,
    activity: audit.rows,
    topBusinesses: topBusinesses.rows.map((row) => ({
      ...row,
      cost: roundCost(row.cost),
      tokens: numeric(row.tokens),
    })),
    rates: usageRates(),
  };
}

export async function businessUsage(businessId) {
  const [usage, series, byModel] = await Promise.all([
    usageSummary('business_id = $1', [businessId]),
    dailySeries({ businessId, days: 30 }),
    query(
      `SELECT COALESCE(model, 'unknown') AS model,
              count(*) FILTER (WHERE type = 'chat')::int AS requests,
              COALESCE(sum(total_tokens), 0)::int AS tokens,
              COALESCE(sum(cost), 0)::float AS cost
         FROM usage_logs WHERE business_id = $1
        GROUP BY 1 ORDER BY requests DESC`,
      [businessId]
    ),
  ]);
  return {
    usage,
    daily: series,
    byModel: byModel.rows.map((row) => ({ ...row, cost: roundCost(row.cost) })),
  };
}
