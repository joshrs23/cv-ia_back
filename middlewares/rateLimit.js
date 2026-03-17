function createRateLimit({ windowMs, max, message }) {
  const store = new Map();

  return (req, res, next) => {
    const forwarded = req.headers['x-forwarded-for'];
    const ip = Array.isArray(forwarded)
      ? forwarded[0]
      : typeof forwarded === 'string'
        ? forwarded.split(',')[0].trim()
        : (req.ip || req.connection?.remoteAddress || 'unknown');
    const key = `${req.path}:${ip}`;
    const now = Date.now();
    const current = store.get(key);

    if (!current || current.expiresAt <= now) {
      store.set(key, { count: 1, expiresAt: now + windowMs });
      return next();
    }

    current.count += 1;
    if (current.count > max) {
      return res.status(429).json({
        success: false,
        message,
        retryAfterMs: current.expiresAt - now
      });
    }

    return next();
  };
}

const loginRateLimit = createRateLimit({
  windowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 10 * 60 * 1000),
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 10),
  message: 'Too many login attempts. Try again later.'
});

const refreshRateLimit = createRateLimit({
  windowMs: Number(process.env.REFRESH_RATE_LIMIT_WINDOW_MS || 5 * 60 * 1000),
  max: Number(process.env.REFRESH_RATE_LIMIT_MAX || 30),
  message: 'Too many refresh attempts. Try again later.'
});

module.exports = {
  loginRateLimit,
  refreshRateLimit
};
