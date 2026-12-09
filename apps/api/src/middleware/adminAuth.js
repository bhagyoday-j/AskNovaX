import { query } from '../db.js';
import { verifyAccessToken } from '../utils/auth.js';

export async function requireBusinessAdmin(req, res, next) {
  try {
    const header = req.get('authorization') || '';
    const token = header.toLowerCase().startsWith('bearer ')
      ? header.slice(7).trim()
      : '';
    const payload = verifyAccessToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Sign in required.' });
    }

    const { rows } = await query(
      `SELECT u.id AS user_id, u.email,
              b.id AS business_id, b.name AS business_name, b.status
         FROM users u
         JOIN business_members bm ON bm.user_id = u.id
         JOIN businesses b ON b.id = bm.business_id
        WHERE u.id = $1 AND b.id = $2`,
      [payload.sub, payload.bid]
    );

    if (!rows[0]) {
      return res.status(401).json({ error: 'Sign in required.' });
    }
    if (rows[0].status !== 'active') {
      return res.status(403).json({ error: 'This business is suspended.' });
    }

    // Tenant scope always comes from the authenticated session.
    req.admin = {
      userId: rows[0].user_id,
      email: rows[0].email,
      businessId: rows[0].business_id,
      businessName: rows[0].business_name,
    };
    return next();
  } catch (error) {
    return next(error);
  }
}
