const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../utils/jwtSecret');

const parseCookies = (cookieHeader = '') =>
  Object.fromEntries(
    String(cookieHeader)
      .split(';')
      .map((item) => {
        const idx = item.indexOf('=');
        if (idx === -1) return ['', ''];
        const key = item.slice(0, idx).trim();
        const value = item.slice(idx + 1).trim();
        try {
          return [key, decodeURIComponent(value)];
        } catch {
          return [key, value];
        }
      })
      .filter(([key]) => key)
  );

module.exports = (req, res, next) => {
  const token = parseCookies(req.headers.cookie).creditwise_token;
  if (!token) return res.status(401).json({ error: 'Authentication is required.' });

  try {
    const payload = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    if (!payload || typeof payload.id !== 'string' || !payload.id.trim()) {
      return res.status(401).json({ error: 'Your session is invalid or has expired.' });
    }
    req.user = { id: payload.id };
    return next();
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or has expired.' });
  }
};
