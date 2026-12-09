import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { hashPassword, passwordProblem } from '../utils/auth.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';
import { businessUsage } from './analytics.js';

const BUSINESS_STATUSES = ['active', 'inactive', 'suspended'];

function likePattern(value) {
  return `%${String(value).replace(/[\\%_]/g, '\\$&')}%`;
}

function businessRow(row) {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    contactEmail: row.contact_email,
    website: row.website,
    suspendedReason: row.suspended_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    widgetKey: row.widget_key || null,
    users: Number(row.user_count || 0),
    conversations: Number(row.conversation_count || 0),
    activeConversations: Number(row.active_conversation_count || 0),
    messages: Number(row.message_count || 0),
    tokens: Number(row.tokens || 0),
    cost: Number(row.cost || 0),
    lastActivityAt: row.last_activity_at || null,
  };
}

export async function listBusinesses({ search = '', status = '', page = 1, pageSize = 20 }) {
  if (status && !BUSINESS_STATUSES.includes(status)) {
    throw badRequest('Unknown business status.');
  }

  const params = [];
  const clauses = [];
  if (search) {
    params.push(likePattern(search));
    clauses.push(`(b.name ILIKE $${params.length} ESCAPE '\\' OR b.contact_email ILIKE $${params.length} ESCAPE '\\')`);
  }
  if (status) {
    params.push(status);
    clauses.push(`b.status = $${params.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const [rows, total] = await Promise.all([
    query(
      `SELECT b.*, wc.widget_key,
              (SELECT count(*)::int FROM users u
                 JOIN business_members bm ON bm.user_id = u.id
                WHERE bm.business_id = b.id) AS user_count,
              (SELECT count(*)::int FROM conversations c WHERE c.business_id = b.id) AS conversation_count,
              (SELECT count(*)::int FROM conversations c
                WHERE c.business_id = b.id AND c.status <> 'closed') AS active_conversation_count,
              (SELECT count(*)::int FROM messages m WHERE m.business_id = b.id) AS message_count,
              (SELECT COALESCE(sum(ul.total_tokens), 0)::int FROM usage_logs ul
                WHERE ul.business_id = b.id) AS tokens,
              (SELECT COALESCE(sum(ul.cost), 0)::float FROM usage_logs ul
                WHERE ul.business_id = b.id) AS cost,
              (SELECT max(c.last_message_at) FROM conversations c WHERE c.business_id = b.id) AS last_activity_at
         FROM businesses b
         LEFT JOIN widget_configs wc ON wc.business_id = b.id
         ${where}
         ORDER BY b.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize]
    ),
    query(`SELECT count(*)::int AS total FROM businesses b ${where}`, params),
  ]);

  const totalCount = total.rows[0].total;
  return {
    businesses: rows.rows.map(businessRow),
    pagination: {
      page,
      pageSize,
      total: totalCount,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    },
  };
}

export async function getBusinessDetail(businessId) {
  const { rows } = await query(
    `SELECT b.*, wc.widget_key, wc.greeting, wc.display_name, wc.launcher_position,
            wc.handover_enabled, wc.appearance, wc.created_at AS widget_created_at
       FROM businesses b
       LEFT JOIN widget_configs wc ON wc.business_id = b.id
      WHERE b.id = $1`,
    [businessId]
  );
  const business = rows[0];
  if (!business) return null;

  const [users, domains, counts, conversations, usage, audit] = await Promise.all([
    query(
      `SELECT u.id, u.email, u.name, u.status, u.last_login_at, u.created_at, bm.role
         FROM users u
         JOIN business_members bm ON bm.user_id = u.id
        WHERE bm.business_id = $1
        ORDER BY bm.created_at`,
      [businessId]
    ),
    query(
      'SELECT id, domain, created_at FROM allowed_domains WHERE business_id = $1 ORDER BY created_at',
      [businessId]
    ),
    query(
      `SELECT
         (SELECT count(*)::int FROM conversations WHERE business_id = $1) AS conversations,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND status <> 'closed') AS active_conversations,
         (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND status = 'waiting_for_human') AS waiting_for_human,
         (SELECT count(*)::int FROM messages WHERE business_id = $1) AS messages,
         (SELECT count(*)::int FROM documents WHERE business_id = $1) AS documents,
         (SELECT count(*)::int FROM unanswered_questions WHERE business_id = $1) AS unanswered`,
      [businessId]
    ),
    query(
      `SELECT id, visitor_id, status, last_message_at, admin_unread_count, created_at
         FROM conversations WHERE business_id = $1
        ORDER BY last_message_at DESC LIMIT 5`,
      [businessId]
    ),
    businessUsage(businessId),
    query(
      `SELECT pal.id, pal.action, pal.metadata, pal.created_at, u.email AS actor_email
         FROM platform_audit_logs pal
         LEFT JOIN users u ON u.id = pal.actor_user_id
        WHERE pal.business_id = $1
        ORDER BY pal.created_at DESC LIMIT 20`,
      [businessId]
    ),
  ]);

  return {
    business: {
      ...businessRow({ ...business, conversation_count: counts.rows[0].conversations }),
      widgetKey: business.widget_key,
      greeting: business.greeting,
      displayName: business.display_name,
      launcherPosition: business.launcher_position,
      handoverEnabled: business.handover_enabled,
    },
    counts: counts.rows[0],
    users: users.rows,
    allowedDomains: domains.rows,
    recentConversations: conversations.rows,
    usage,
    audit: audit.rows,
  };
}

export async function setBusinessStatus({ businessId, status, reason, actorUserId }) {
  if (!BUSINESS_STATUSES.includes(status)) throw badRequest('Unknown business status.');

  const trimmedReason =
    typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 300) : null;

  const result = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE businesses
          SET status = $2,
              suspended_reason = CASE WHEN $2 = 'suspended' THEN $3 ELSE NULL END,
              updated_at = now()
        WHERE id = $1
        RETURNING id, name, status, suspended_reason, updated_at`,
      [businessId, status, trimmedReason]
    );
    if (!rows[0]) return null;

    await client.query(
      `INSERT INTO platform_audit_logs (actor_user_id, business_id, action, metadata)
       VALUES ($1, $2, $3, $4)`,
      [actorUserId, businessId, `business.status.${status}`, JSON.stringify({ reason: trimmedReason })]
    );
    return rows[0];
  });

  if (!result) throw notFound('Business not found.');
  return result;
}

export async function listUsers({ search = '', role = '', page = 1, pageSize = 20 }) {
  if (role && !['super_admin', 'business_admin'].includes(role)) {
    throw badRequest('Unknown role filter.');
  }

  const params = [];
  const clauses = [];
  if (search) {
    params.push(likePattern(search));
    clauses.push(`(u.email ILIKE $${params.length} ESCAPE '\\' OR u.name ILIKE $${params.length} ESCAPE '\\')`);
  }
  if (role === 'super_admin') clauses.push(`u.platform_role = 'super_admin'`);
  if (role === 'business_admin') clauses.push('u.platform_role IS NULL');
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

  const [rows, total] = await Promise.all([
    query(
      `SELECT u.id, u.email, u.name, u.status, u.platform_role, u.last_login_at, u.created_at,
              b.id AS business_id, b.name AS business_name, b.status AS business_status, bm.role
         FROM users u
         LEFT JOIN business_members bm ON bm.user_id = u.id
         LEFT JOIN businesses b ON b.id = bm.business_id
         ${where}
         ORDER BY u.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, (page - 1) * pageSize]
    ),
    query(`SELECT count(*)::int AS total FROM users u ${where}`, params),
  ]);

  return {
    users: rows.rows,
    pagination: {
      page,
      pageSize,
      total: total.rows[0].total,
      totalPages: Math.max(1, Math.ceil(total.rows[0].total / pageSize)),
    },
  };
}

export async function createUser({ email, password, name, role, businessId, actorUserId }) {
  const problem = passwordProblem(password);
  if (problem) throw badRequest(problem);
  if (!['super_admin', 'business_admin'].includes(role)) throw badRequest('Unknown role.');

  const normalizedEmail = String(email || '').toLowerCase().trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 320) {
    throw badRequest('Enter a valid email address.');
  }
  if (role === 'business_admin' && !businessId) {
    throw badRequest('Select a business for a business admin.');
  }

  const passwordHash = await hashPassword(password);

  try {
    return await withTransaction(async (client) => {
      if (role === 'business_admin') {
        const business = await client.query('SELECT id FROM businesses WHERE id = $1', [businessId]);
        if (!business.rows[0]) throw notFound('Business not found.');
      }

      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, name, platform_role)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, name, platform_role, status, created_at`,
        [normalizedEmail, passwordHash, String(name || '').trim().slice(0, 120) || null, role === 'super_admin' ? 'super_admin' : null]
      );

      if (role === 'business_admin') {
        await client.query(
          `INSERT INTO business_members (business_id, user_id, role)
           VALUES ($1, $2, 'business_admin')`,
          [businessId, rows[0].id]
        );
      }

      await client.query(
        `INSERT INTO platform_audit_logs (actor_user_id, business_id, action, metadata)
         VALUES ($1, $2, $3, $4)`,
        [
          actorUserId,
          role === 'business_admin' ? businessId : null,
          role === 'super_admin' ? 'user.super_admin.created' : 'user.business_admin.created',
          JSON.stringify({ email: normalizedEmail, userId: rows[0].id }),
        ]
      );

      return rows[0];
    });
  } catch (error) {
    if (error.code === '23505') throw conflict('An account with this email already exists.');
    throw error;
  }
}

export async function setUserStatus({ userId, status, actorUserId }) {
  if (!['active', 'disabled'].includes(status)) throw badRequest('Unknown user status.');
  if (userId === actorUserId && status === 'disabled') {
    throw badRequest('You cannot disable your own account.');
  }

  return withTransaction(async (client) => {
    const target = await client.query(
      'SELECT id, email, platform_role, status FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );
    if (!target.rows[0]) throw notFound('User not found.');

    if (target.rows[0].platform_role === 'super_admin' && status === 'disabled') {
      const remaining = await client.query(
        `SELECT count(*)::int AS count FROM users
          WHERE platform_role = 'super_admin' AND status = 'active' AND id <> $1`,
        [userId]
      );
      if (remaining.rows[0].count === 0) {
        throw badRequest('At least one active super admin is required.');
      }
    }

    const { rows } = await client.query(
      `UPDATE users SET status = $2 WHERE id = $1
       RETURNING id, email, name, platform_role, status`,
      [userId, status]
    );

    await client.query(
      `INSERT INTO platform_audit_logs (actor_user_id, action, metadata)
       VALUES ($1, $2, $3)`,
      [actorUserId, `user.status.${status}`, JSON.stringify({ userId, email: rows[0].email })]
    );

    return rows[0];
  });
}

export async function resetUserPassword({ userId, password, actorUserId }) {
  const problem = passwordProblem(password);
  if (problem) throw badRequest(problem);
  const passwordHash = await hashPassword(password);

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE users SET password_hash = $2 WHERE id = $1
       RETURNING id, email`,
      [userId, passwordHash]
    );
    if (!rows[0]) throw notFound('User not found.');

    await client.query(
      `INSERT INTO platform_audit_logs (actor_user_id, action, metadata)
       VALUES ($1, 'user.password.reset', $2)`,
      [actorUserId, JSON.stringify({ userId, email: rows[0].email })]
    );
    return rows[0];
  });
}

export async function listAudit({ page = 1, pageSize = 20 }) {
  const [rows, total] = await Promise.all([
    query(
      `SELECT pal.id, pal.action, pal.metadata, pal.created_at,
              u.email AS actor_email, b.name AS business_name, b.id AS business_id
         FROM platform_audit_logs pal
         LEFT JOIN users u ON u.id = pal.actor_user_id
         LEFT JOIN businesses b ON b.id = pal.business_id
        ORDER BY pal.created_at DESC
        LIMIT $1 OFFSET $2`,
      [pageSize, (page - 1) * pageSize]
    ),
    query('SELECT count(*)::int AS total FROM platform_audit_logs'),
  ]);

  return {
    activity: rows.rows,
    pagination: {
      page,
      pageSize,
      total: total.rows[0].total,
      totalPages: Math.max(1, Math.ceil(total.rows[0].total / pageSize)),
    },
  };
}

export async function systemHealth() {
  const startedAt = Date.now();
  let databaseOk = true;
  let migrations = null;
  try {
    await query('SELECT 1');
    const { rows } = await query('SELECT count(*)::int AS count FROM schema_migrations');
    migrations = rows[0].count;
  } catch {
    databaseOk = false;
  }
  const databaseLatencyMs = Date.now() - startedAt;

  const queue = databaseOk
    ? (
        await query(
          `SELECT
             count(*) FILTER (WHERE status = 'queued')::int AS queued,
             count(*) FILTER (WHERE status = 'processing')::int AS processing,
             count(*) FILTER (WHERE status = 'failed')::int AS failed
           FROM ingestion_jobs`
        )
      ).rows[0]
    : { queued: null, processing: null, failed: null };

  const memory = process.memoryUsage();
  return {
    status: databaseOk ? 'ok' : 'degraded',
    time: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    version: process.env.npm_package_version || '0.1.0',
    node: process.version,
    database: {
      ok: databaseOk,
      latencyMs: databaseLatencyMs,
      migrations,
    },
    llm: {
      configured: Boolean(config.llm.apiKey),
      model: config.llm.model,
      baseUrl: config.llm.baseUrl,
    },
    embeddings: {
      model: config.embeddings.model,
      dimensions: config.embeddings.dimensions,
    },
    ingestion: queue,
    memory: {
      rssMb: Math.round(memory.rss / (1024 * 1024)),
      heapUsedMb: Math.round(memory.heapUsed / (1024 * 1024)),
    },
  };
}
