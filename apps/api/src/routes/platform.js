import { Router } from 'express';
import { config } from '../config.js';
import { query } from '../db.js';
import { requireSuperAdmin } from '../middleware/adminAuth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { platformStats } from '../services/analytics.js';
import {
  createUser,
  getBusinessDetail,
  listAudit,
  listBusinesses,
  listUsers,
  resetUserPassword,
  setBusinessStatus,
  setUserStatus,
  systemHealth,
} from '../services/platform.js';
import { signAccessToken, verifyPassword } from '../utils/auth.js';

const router = Router();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const loginLimiter = rateLimit({
  max: config.rateLimit.loginMax,
  windowMs: config.rateLimit.loginWindowMs,
  key: (req) => `platform:${req.ip}`,
  message: 'Too many sign-in attempts. Please wait and try again.',
  skipSuccessful: true,
});

const platformLimiter = rateLimit({
  max: config.rateLimit.adminMax,
  windowMs: config.rateLimit.adminWindowMs,
  key: (req) => `platform:${req.ip}`,
  message: 'Too many requests. Please slow down.',
});

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function positiveInt(value, fallback, max) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

function cleanString(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = cleanString(req.body?.email, 320).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) return fail(res, 400, 'Email and password are required.');
    if (password.length > 200) return fail(res, 401, 'Invalid email or password.');

    const { rows } = await query(
      `SELECT id, email, name, password_hash, platform_role, status
         FROM users WHERE lower(email) = $1`,
      [email]
    );
    const user = rows[0];
    const valid = user ? await verifyPassword(password, user.password_hash) : false;

    if (!valid || user.platform_role !== 'super_admin') {
      return fail(res, 401, 'Invalid email or password.');
    }
    if (user.status !== 'active') {
      return fail(res, 403, 'This platform account has been disabled.');
    }

    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);

    return res.json({
      token: signAccessToken({ userId: user.id, scope: 'platform' }),
      tokenType: 'Bearer',
      expiresIn: Math.floor(config.auth.tokenTtlMs / 1000),
      user: { id: user.id, email: user.email, name: user.name, role: 'super_admin' },
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/logout', (req, res) => res.status(204).end());

router.use(platformLimiter);
router.use(requireSuperAdmin);

router.get('/me', async (req, res) => {
  return res.json({
    user: { ...req.superAdmin, role: 'super_admin' },
    platform: { name: 'AskNovaX', env: config.env },
  });
});

router.get('/stats', async (req, res, next) => {
  try {
    return res.json(await platformStats());
  } catch (error) {
    return next(error);
  }
});

router.get('/businesses', async (req, res, next) => {
  try {
    const status = cleanString(req.query.status, 20);
    return res.json(
      await listBusinesses({
        search: cleanString(req.query.q, 200),
        status,
        page: positiveInt(req.query.page, 1, 100000),
        pageSize: positiveInt(req.query.pageSize, 20, 50),
      })
    );
  } catch (error) {
    return next(error);
  }
});

router.get('/businesses/:id', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Business not found.');
    const detail = await getBusinessDetail(req.params.id);
    if (!detail) return fail(res, 404, 'Business not found.');
    return res.json(detail);
  } catch (error) {
    return next(error);
  }
});

router.post('/businesses/:id/status', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'Business not found.');
    const business = await setBusinessStatus({
      businessId: req.params.id,
      status: req.body?.status,
      reason: req.body?.reason,
      actorUserId: req.superAdmin.userId,
    });
    return res.json({ business });
  } catch (error) {
    return next(error);
  }
});

router.get('/users', async (req, res, next) => {
  try {
    return res.json(
      await listUsers({
        search: cleanString(req.query.q, 200),
        role: cleanString(req.query.role, 30),
        page: positiveInt(req.query.page, 1, 100000),
        pageSize: positiveInt(req.query.pageSize, 20, 50),
      })
    );
  } catch (error) {
    return next(error);
  }
});

router.post('/users', async (req, res, next) => {
  try {
    const user = await createUser({
      email: req.body?.email,
      password: req.body?.password,
      name: req.body?.name,
      role: req.body?.role,
      businessId: req.body?.businessId || null,
      actorUserId: req.superAdmin.userId,
    });
    return res.status(201).json({ user });
  } catch (error) {
    return next(error);
  }
});

router.post('/users/:id/status', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'User not found.');
    const user = await setUserStatus({
      userId: req.params.id,
      status: req.body?.status,
      actorUserId: req.superAdmin.userId,
    });
    return res.json({ user });
  } catch (error) {
    return next(error);
  }
});

router.post('/users/:id/password', async (req, res, next) => {
  try {
    if (!isUuid(req.params.id)) return fail(res, 404, 'User not found.');
    const user = await resetUserPassword({
      userId: req.params.id,
      password: req.body?.password,
      actorUserId: req.superAdmin.userId,
    });
    return res.json({ user });
  } catch (error) {
    return next(error);
  }
});

router.get('/audit', async (req, res, next) => {
  try {
    return res.json(
      await listAudit({
        page: positiveInt(req.query.page, 1, 100000),
        pageSize: positiveInt(req.query.pageSize, 20, 100),
      })
    );
  } catch (error) {
    return next(error);
  }
});

router.get('/health', async (req, res, next) => {
  try {
    const health = await systemHealth();
    return res.status(health.database.ok ? 200 : 503).json(health);
  } catch (error) {
    return next(error);
  }
});

export default router;
