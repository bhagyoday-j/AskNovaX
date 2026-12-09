import { query } from '../db.js';
import { bearerToken, verifyAccessToken } from '../utils/auth.js';

/**
 * Business admin authentication. The tenant scope always comes from the signed
 * token and the membership row; `business_id` in a request body is never trusted.
 */
export async function requireBusinessAdmin(req, res, next) {
  try {
    const payload = verifyAccessToken(bearerToken(req));
    if (!payload || payload.scp !== 'business') {
      return res.status(401).json({ error: 'Sign in required.' });
    }

    const { rows } = await query(
      `SELECT u.id AS user_id, u.email, u.name, u.status AS user_status,
              b.id AS business_id, b.name AS business_name, b.status AS business_status
         FROM users u
         JOIN business_members bm ON bm.user_id = u.id
         JOIN businesses b ON b.id = bm.business_id
        WHERE u.id = $1 AND b.id = $2`,
      [payload.sub, payload.bid]
    );

    if (!rows[0]) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    if (rows[0].user_status !== 'active') {
      return res.status(403).json({ error: 'This account has been disabled.' });
    }
    if (rows[0].business_status === 'suspended') {
      return res.status(403).json({ error: 'This business is suspended. Contact platform support.' });
    }
    if (rows[0].business_status === 'inactive') {
      return res.status(403).json({ error: 'This business workspace is inactive.' });
    }

    req.admin = {
      userId: rows[0].user_id,
      email: rows[0].email,
      name: rows[0].name,
      businessId: rows[0].business_id,
      businessName: rows[0].business_name,
    };
    return next();
  } catch (error) {
    return next(error);
  }
}

/** Platform (super admin) authentication. Platform tokens can never be business tokens. */
export async function requireSuperAdmin(req, res, next) {
  try {
    const payload = verifyAccessToken(bearerToken(req));
    if (!payload || payload.scp !== 'platform') {
      return res.status(401).json({ error: 'Platform sign in required.' });
    }

    const { rows } = await query(
      `SELECT id, email, name, platform_role, status
         FROM users
        WHERE id = $1`,
      [payload.sub]
    );

    const user = rows[0];
    if (!user || user.platform_role !== 'super_admin' || user.status !== 'active') {
      return res.status(403).json({ error: 'Super admin access required.' });
    }

    req.superAdmin = { userId: user.id, email: user.email, name: user.name };
    return next();
  } catch (error) {
    return next(error);
  }
}
