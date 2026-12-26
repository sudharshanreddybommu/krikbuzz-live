/**
 * Sliding-window in-memory rate limiter.
 */
export function createRateLimiter({ max, windowMs, keyFn, message = 'Too many requests' }) {
  const hits = new Map();

  // Periodic cleanup to avoid unbounded memory growth
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, timestamps] of hits.entries()) {
      const valid = timestamps.filter((t) => now - t < windowMs);
      if (valid.length === 0) hits.delete(k);
      else hits.set(k, valid);
    }
  }, Math.max(windowMs, 10000));
  cleanup.unref();

  return (req, res, next) => {
    const key = keyFn(req);
    const now = Date.now();
    const prev = hits.get(key) || [];
    const recent = prev.filter((t) => now - t < windowMs);

    if (recent.length >= max) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: message,
        retryAfterSeconds: retryAfterSec,
      });
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}
