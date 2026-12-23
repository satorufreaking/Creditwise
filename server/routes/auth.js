const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const User = require('../models/User');
const requireAuth = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { getStorageMode } = require('../config/db');
const memoryStore = require('../utils/memoryStore');
const { jwtSecret } = require('../utils/jwtSecret');

const router = express.Router();

const authLimiter = createRateLimiter({
  windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 30,
  message: 'Too many authentication attempts. Please wait a moment and try again.',
  keyGenerator: (req) => req.ip || 'unknown',
});

const authSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(254),
  password: z.string().min(8).max(128),
}).strict();
const loginSchema = authSchema.pick({ email: true, password: true }).strict();
const resetRequestSchema = z.object({ email: z.string().trim().email().max(254) }).strict();
const resetPasswordSchema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/i), password: z.string().min(8).max(128) }).strict();

const isHttpsRequest = (req) => {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (forwardedProto === 'https') return true;
  if (typeof req.headers.origin === 'string' && req.headers.origin.startsWith('https://')) return true;
  return false;
};
const getCookieOptions = (req) => {
  const secure = isHttpsRequest(req);
  return {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    ...(secure ? { partitioned: true } : {}),
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  };
};
const getClearCookieOptions = (req) => {
  const secure = isHttpsRequest(req);
  return {
    httpOnly: true,
    sameSite: secure ? 'none' : 'lax',
    secure,
    ...(secure ? { partitioned: true } : {}),
    path: '/',
  };
};

const publicUser = (user) => ({ id: String(user._id), name: user.name, email: user.email });
const setSession = (req, res, user) => res.cookie(
  'creditwise_token',
  jwt.sign({ id: String(user._id) }, jwtSecret, { algorithm: 'HS256', expiresIn: '7d' }),
  getCookieOptions(req)
);
const invalidInput = (res, validation) => res.status(400).json({
  error: 'Invalid authentication input.',
  details: validation.error.issues.map(({ path, message }) => ({ field: path.join('.'), message })),
});
const dbUnavailable = (res) => res.status(503).json({
  error: 'Database is currently unavailable. Please try again later.',
  code: 'DATABASE_UNAVAILABLE',
});

router.post('/register', authLimiter, async (req, res, next) => {
  const validation = authSchema.safeParse(req.body);
  if (!validation.success) return invalidInput(res, validation);
  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  try {
    const email = validation.data.email.toLowerCase();
    if (mode === 'mongo') {
      const existing = await User.exists({ email });
      if (existing) return res.status(409).json({ error: 'An account with this email already exists.' });
      const user = await User.create({ name: validation.data.name, email, password: validation.data.password });
      setSession(req, res, user);
      return res.status(201).json({ user: publicUser(user) });
    }
    const existing = await memoryStore.userExistsByEmail(email);
    if (existing) return res.status(409).json({ error: 'An account with this email already exists.' });
    const user = await memoryStore.createUser({ name: validation.data.name, email, password: validation.data.password });
    setSession(req, res, user);
    return res.status(201).json({ user: publicUser(user) });
  } catch (error) { return next(error); }
});

router.post('/login', authLimiter, async (req, res, next) => {
  const validation = loginSchema.safeParse(req.body);
  if (!validation.success) return invalidInput(res, validation);
  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  try {
    const email = validation.data.email.toLowerCase();
    if (mode === 'mongo') {
      const user = await User.findOne({ email }).select('+password');
      if (!user || !(await user.comparePassword(validation.data.password))) return res.status(401).json({ error: 'Invalid email or password.' });
      setSession(req, res, user);
      return res.json({ user: publicUser(user) });
    }
    const user = await memoryStore.findUserByEmail(email);
    if (!user || !(await memoryStore.comparePassword(user, validation.data.password))) return res.status(401).json({ error: 'Invalid email or password.' });
    setSession(req, res, user);
    return res.json({ user: publicUser(user) });
  } catch (error) { return next(error); }
});

router.post('/logout', (req, res) => {
  res.clearCookie('creditwise_token', getClearCookieOptions(req));
  return res.status(204).end();
});

router.post('/request-password-reset', authLimiter, async (req, res, next) => {
  const validation = resetRequestSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: 'Enter a valid email address.' });
  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  const resetToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  try {
    const email = validation.data.email.toLowerCase();
    let userFound = false;
    if (mode === 'mongo') {
      const user = await User.findOne({ email }).select('+passwordResetTokenHash +passwordResetExpiresAt');
      if (user) {
        userFound = true;
        user.passwordResetTokenHash = tokenHash;
        user.passwordResetExpiresAt = expiresAt;
        await user.save();
      }
    } else {
      const user = await memoryStore.findUserByEmail(email);
      if (user) {
        userFound = true;
        await memoryStore.setPasswordResetToken(user._id, tokenHash, expiresAt);
      }
    }
    const response = { message: 'If an account matches that email, password reset instructions are available.' };
    if (process.env.NODE_ENV !== 'production') {
      if (userFound) {
        response.developmentResetToken = resetToken;
        response.message = 'Email delivery is not configured in this preview. Use the one-time reset button below.';
      } else {
        response.message = 'No account matches that email in the current session. Please create an account first or check the email spelling.';
      }
    }
    return res.json(response);
  } catch (error) { return next(error); }
});

router.post('/reset-password', authLimiter, async (req, res, next) => {
  const validation = resetPasswordSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: 'Reset token or password is invalid.' });
  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  const tokenHash = crypto.createHash('sha256').update(validation.data.token).digest('hex');
  try {
    let user;
    if (mode === 'mongo') {
      user = await User.findOneAndUpdate(
        { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() } },
        { $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 } },
        { new: true },
      ).select('+password');
      if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
      user.password = validation.data.password;
      await user.save();
    } else {
      user = await memoryStore.consumeResetTokenAndUpdatePassword(tokenHash, validation.data.password);
      if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
    }
    res.clearCookie('creditwise_token', getClearCookieOptions(req));
    return res.json({ message: 'Your password has been reset. Please log in.' });
  } catch (error) { return next(error); }
});

router.get('/me', requireAuth, async (req, res, next) => {
  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  try {
    const user = mode === 'mongo'
      ? await User.findById(req.user.id)
      : await memoryStore.findUserById(req.user.id);
    if (!user) return res.status(401).json({ error: 'Your session is invalid or has expired.' });
    return res.json({ user: publicUser(user) });
  } catch (error) { return next(error); }
});

module.exports = router;
