/**
 * Small in-process fixed-window rate limiter. One API instance owns the map,
 * which matches the current architecture; swap for Redis if the API is scaled
 * horizontally.
 */
export function rateLimit({ windowMs, max, key, message, skipSuccessful = false }) {
  const hits = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [entryKey, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(entryKey);
    }
    // Hard cap so a flood of unique keys cannot grow memory without bound.
    if (hits.size > 50000) hits.clear();
  }, Math.max(windowMs, 30_000));
  cleanup.unref();

  return (req, res, next) => {
    const entryKey = key ? key(req) : req.ip;
    const now = Date.now();

    // Successful sign-ins should not consume a brute-force quota; only
    // failed attempts count towards the limit.
    if (skipSuccessful) {
      res.on('finish', () => {
        if (res.statusCode >= 400) return;
        const current = hits.get(entryKey);
        if (current && current.count > 0) current.count -= 1;
      });
    }

    const entry = hits.get(entryKey);

    if (!entry || entry.resetAt <= now) {
      hits.set(entryKey, { count: 1, resetAt: now + windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', '0');
      return res.status(429).json({
        error: message || 'Too many requests. Please wait a moment and try again.',
        retryAfter,
      });
    }

    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    return next();
  };
}
