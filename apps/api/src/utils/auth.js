import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from '../config.js';

const scrypt = promisify(scryptCallback);
const SCOPES = new Set(['business', 'platform']);

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function sign(data) {
  return createHmac('sha256', config.auth.secret).update(data).digest('base64url');
}

/** Returns a human readable problem with a password, or null when it is acceptable. */
export function passwordProblem(password) {
  if (typeof password !== 'string') return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 200) return 'Password must be 200 characters or fewer.';
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

/**
 * Hashes a password as `scrypt$salt$hash`. Kept dependency-free for the
 * single-server setup; packages/database/seed.js writes the same format.
 */
export async function hashPassword(password) {
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);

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

/**
 * Issues a signed, expiring access token.
 * Business tokens carry the business id; platform tokens must not.
 */
export function signAccessToken({ userId, businessId = null, scope = 'business' }) {
  if (!SCOPES.has(scope)) throw new Error(`Unknown token scope: ${scope}`);
  if (scope === 'business' && typeof businessId !== 'string') {
    throw new Error('Business tokens require a business id.');
  }

  const now = Date.now();
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      sub: userId,
      bid: scope === 'business' ? businessId : null,
      scp: scope,
      iat: Math.floor(now / 1000),
      exp: Math.floor((now + config.auth.tokenTtlMs) / 1000),
    })
  );
  const data = `${header}.${payload}`;
  return `${data}.${sign(data)}`;
}

/** Returns the token payload, or null when malformed, forged or expired. */
export function verifyAccessToken(token) {
  if (typeof token !== 'string' || token.length === 0 || token.length > 4096) return null;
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

  if (!payload || typeof payload.sub !== 'string') return null;

  // Tokens issued before scopes existed are business tokens.
  const scope = payload.scp === undefined ? 'business' : payload.scp;
  if (!SCOPES.has(scope)) return null;
  if (scope === 'business' && typeof payload.bid !== 'string') return null;

  if (typeof payload.exp !== 'number' || payload.exp * 1000 <= Date.now()) {
    return null;
  }
  if (typeof payload.iat === 'number' && payload.iat * 1000 > Date.now() + 60_000) {
    return null;
  }

  return { ...payload, scp: scope };
}

/** Reads a bearer token from the Authorization header. */
export function bearerToken(req) {
  const header = req.get('authorization') || '';
  return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
}
