import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config.js';

const scrypt = promisify(scryptCallback);

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function sign(data) {
  return createHmac('sha256', config.auth.secret).update(data).digest('base64url');
}

/**
 * Hashes a password as `scrypt$salt$hash`. Kept dependency-free for the
 * single-server setup; packages/database/seed.js writes the same format.
 */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64);
  return `scrypt$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;

  let expected;
  try {
    expected = Buffer.from(hash, 'hex');
  } catch {
    return false;
  }
  const key = await scrypt(password, salt, expected.length || 64);
  return expected.length === key.length && timingSafeEqual(expected, key);
}

/** Issues a signed, expiring access token for a business admin. */
export function signAccessToken({ userId, businessId }) {
  const now = Date.now();
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      sub: userId,
      bid: businessId,
      iat: Math.floor(now / 1000),
      exp: Math.floor((now + config.auth.tokenTtlMs) / 1000),
    })
  );
  const data = `${header}.${payload}`;
  return `${data}.${sign(data)}`;
}

/** Returns the token payload, or null when malformed, forged or expired. */
export function verifyAccessToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const data = `${parts[0]}.${parts[1]}`;
  const expected = Buffer.from(sign(data));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!payload || typeof payload.sub !== 'string' || typeof payload.bid !== 'string') {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) {
    return null;
  }
  return payload;
}
