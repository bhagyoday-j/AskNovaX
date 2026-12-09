import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { hashPassword, passwordProblem, signAccessToken } from '../utils/auth.js';
import { normalizeDomainInput } from '../utils/origin.js';

const router = Router();

const registerLimiter = rateLimit({
  max: config.rateLimit.registerMax,
  windowMs: config.rateLimit.registerWindowMs,
  key: (req) => req.ip,
  message: 'Too many sign-up attempts. Please wait and try again later.',
});

function fail(res, status, error) {
  return res.status(status).json({ error });
}

function cleanString(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function widgetKey() {
  return `wk_${randomBytes(20).toString('hex')}`;
}

function installSnippet(req, key) {
  const base = config.publicApiBase || `${req.protocol}://${req.get('host')}`;
  return `<script src="${base}/widget/loader.js" data-widget-key="${key}" async></script>`;
}

/**
 * Creates a business workspace and its first admin in one transaction.
 * Public registration can only ever create a business admin.
 */
router.post('/register', registerLimiter, async (req, res, next) => {
  try {
    const body = req.body ?? {};
    const businessName = cleanString(body.businessName, 81);
    const email = cleanString(body.email, 321).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const contactName = cleanString(body.name, 120);
    const rawWebsite = cleanString(body.website, 255);

    if (businessName.length < 2) return fail(res, 400, 'Business name must be at least 2 characters.');
    if (businessName.length > 80) return fail(res, 400, 'Business name must be 80 characters or fewer.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
      return fail(res, 400, 'Enter a valid email address.');
    }
    const problem = passwordProblem(password);
    if (problem) return fail(res, 400, problem);

    let website = null;
    let allowedDomain = null;
    if (rawWebsite) {
      allowedDomain = normalizeDomainInput(rawWebsite);
      if (!allowedDomain) {
        return fail(res, 400, 'Website must be a valid domain, for example https://example.com.');
      }
      website = allowedDomain;
    }

    const passwordHash = await hashPassword(password);

    let result;
    try {
      result = await withTransaction(async (client) => {
        const existing = await client.query('SELECT id FROM users WHERE lower(email) = $1', [email]);
        if (existing.rows[0]) throw Object.assign(new Error('duplicate'), { code: 'DUPLICATE_EMAIL' });

        const business = await client.query(
          `INSERT INTO businesses (name, status, contact_email, website, updated_at)
           VALUES ($1, 'active', $2, $3, now())
           RETURNING id, name, status, created_at`,
          [businessName, email, website]
        );

        const user = await client.query(
          `INSERT INTO users (email, password_hash, name, status)
           VALUES ($1, $2, $3, 'active')
           RETURNING id, email, name`,
          [email, passwordHash, contactName || null]
        );

        await client.query(
          `INSERT INTO business_members (business_id, user_id, role)
           VALUES ($1, $2, 'business_admin')`,
          [business.rows[0].id, user.rows[0].id]
        );

        const key = widgetKey();
        await client.query(
          `INSERT INTO widget_configs (business_id, widget_key, greeting, display_name)
           VALUES ($1, $2, $3, $4)`,
          [
            business.rows[0].id,
            key,
            `Hi! I'm the assistant for ${businessName}. How can I help you today?`,
            businessName,
          ]
        );

        if (allowedDomain) {
          await client.query(
            `INSERT INTO allowed_domains (business_id, domain) VALUES ($1, $2)`,
            [business.rows[0].id, allowedDomain]
          );
        }

        await client.query(
          `INSERT INTO platform_audit_logs (actor_user_id, business_id, action, metadata)
           VALUES ($1, $2, 'business.registered', $3)`,
          [user.rows[0].id, business.rows[0].id, JSON.stringify({ email, businessName })]
        );

        return { business: business.rows[0], user: user.rows[0], widgetKey: key };
      });
    } catch (error) {
      if (error.code === 'DUPLICATE_EMAIL' || error.code === '23505') {
        return fail(res, 409, 'An account with this email already exists.');
      }
      throw error;
    }

    const token = signAccessToken({
      userId: result.user.id,
      businessId: result.business.id,
      scope: 'business',
    });

    return res.status(201).json({
      token,
      tokenType: 'Bearer',
      expiresIn: Math.floor(config.auth.tokenTtlMs / 1000),
      user: result.user,
      business: result.business,
      widget: {
        widgetKey: result.widgetKey,
        installSnippet: installSnippet(req, result.widgetKey),
        allowedDomain,
      },
    });
  } catch (error) {
    return next(error);
  }
});

/** Public onboarding checklist state for a signed-in business admin. */
router.get('/status', async (req, res) => {
  return res.json({ registrationOpen: true });
});

export default router;
