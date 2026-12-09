import { config } from '../config.js';
import { isOriginAllowed, normalizeOrigin } from '../utils/origin.js';

/**
 * Baseline security headers for every response. HTML responses get a strict
 * CSP; API responses are JSON so most directives are irrelevant to them.
 */
export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (!config.isDev && config.env === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

/** Applies a CSP suited to the dashboard SPA and the static demo page. */
export function contentSecurityPolicy(req, res, next) {
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      'font-src https://fonts.gstatic.com data:',
      "img-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ')
  );
  next();
}

/**
 * CORS for the public widget API. Browsers enforce CORS, but authorization is
 * still done server-side: every widget route validates the widget key, the
 * business status and the Origin against that business's allowed domains.
 */
export function widgetCors(req, res, next) {
  const origin = normalizeOrigin(req.get('origin'));
  res.setHeader('Vary', 'Origin, Access-Control-Request-Headers');

  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Last-Event-ID');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
}

/**
 * CORS for the admin API. The dashboard is served same-origin, so this only
 * matters for explicitly configured extra origins.
 */
export function adminCors(req, res, next) {
  const origin = normalizeOrigin(req.get('origin'));
  const allowed = config.security.adminOrigins.some(
    (entry) => normalizeOrigin(entry) === origin
  );

  if (origin && allowed) {
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept');
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    return allowed || !origin ? res.sendStatus(204) : res.sendStatus(403);
  }
  return next();
}

/**
 * Returns an error message when the request origin is not allowed for this
 * widget, and null when it is. Never trusts a client supplied business id.
 */
export function originProblem(req, { domains, allowMissing }) {
  const origin = req.get('origin');
  if (!origin) {
    return allowMissing ? null : 'Missing Origin header.';
  }
  return isOriginAllowed(origin, domains) ? null : 'This website is not allowed to use this widget.';
}
