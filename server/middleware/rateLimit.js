// Zero-dependency fixed-window in-memory rate limiter for Express routes.
const createRateLimiter = ({
  windowMs = 60 * 1000,
  max = 20,
  message = 'Too many requests. Please wait a moment and try again.',
  keyGenerator = (req) => req.user?.id || req.ip || 'unknown',
} = {}) => {
  const buckets = new Map();

  // Periodically prune expired entries so memory stays bounded.
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of buckets.entries()) {
      if (entry.resetAt <= now) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 60 * 1000));
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    const now = Date.now();
    const key = String(keyGenerator(req));
    let entry = buckets.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      buckets.set(key, entry);
    }

    entry.count += 1;
    const remaining = Math.max(0, max - entry.count);
    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (entry.count > max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        error: message,
        code: 'RATE_LIMITED',
      });
    }

    return next();
  };
};

module.exports = { createRateLimiter };
