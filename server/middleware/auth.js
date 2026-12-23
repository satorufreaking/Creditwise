const jwt = require('jsonwebtoken');

const parseCookies = (cookieHeader = '') => Object.fromEntries(cookieHeader.split(';').map((item) => item.trim().split('=').map(decodeURIComponent)).filter(([key]) => key));

module.exports = (req, res, next) => {
  const token = parseCookies(req.headers.cookie).creditwise_token;
  if (!token) return res.status(401).json({ error: 'Authentication is required.' });

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ error: 'Your session is invalid or has expired.' });
  }
};
