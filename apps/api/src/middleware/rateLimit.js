export function rateLimit({ windowMs, max, key }) {
  const hits = new Map();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [entryKey, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(entryKey);
    }
  }, windowMs);
  cleanup.unref();

  return (req, res, next) => {
    const entryKey = key ? key(req) : req.ip;
    const now = Date.now();
    const entry = hits.get(entryKey);

    if (!entry || entry.resetAt <= now) {
      hits.set(entryKey, { count: 1, resetAt: now + windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: 'Too many messages. Please wait a moment and try again.',
      });
    }

    return next();
  };
}
