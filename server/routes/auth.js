const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const User = require('../models/User');
const requireAuth = require('../middleware/auth');

const router = express.Router();
const authSchema = z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email(), password: z.string().min(8).max(128) });
const loginSchema = authSchema.pick({ email: true, password: true });
const resetRequestSchema = z.object({ email: z.string().trim().email() });
const resetPasswordSchema = z.object({ token: z.string().length(64), password: z.string().min(8).max(128) });
const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 24 * 60 * 60 * 1000, path: '/' };
const publicUser = (user) => ({ id: user._id, name: user.name, email: user.email });
const setSession = (res, user) => res.cookie('creditwise_token', jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' }), cookieOptions);
const invalidInput = (res, validation) => res.status(400).json({ error: 'Invalid authentication input.', details: validation.error.issues.map(({ path, message }) => ({ field: path.join('.'), message })) });

router.post('/register', async (req, res, next) => {
  const validation = authSchema.safeParse(req.body);
  if (!validation.success) return invalidInput(res, validation);
  try {
    const existing = await User.exists({ email: validation.data.email.toLowerCase() });
    if (existing) return res.status(409).json({ error: 'An account with this email already exists.' });
    const user = await User.create({ ...validation.data, email: validation.data.email.toLowerCase() });
    setSession(res, user);
    return res.status(201).json({ user: publicUser(user) });
  } catch (error) { return next(error); }
});

router.post('/login', async (req, res, next) => {
  const validation = loginSchema.safeParse(req.body);
  if (!validation.success) return invalidInput(res, validation);
  try {
    const user = await User.findOne({ email: validation.data.email.toLowerCase() }).select('+password');
    if (!user || !(await user.comparePassword(validation.data.password))) return res.status(401).json({ error: 'Invalid email or password.' });
    setSession(res, user);
    return res.json({ user: publicUser(user) });
  } catch (error) { return next(error); }
});

router.post('/logout', (req, res) => { res.clearCookie('creditwise_token', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' }); return res.status(204).end(); });

router.post('/request-password-reset', async (req, res, next) => {
  const validation = resetRequestSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: 'Enter a valid email address.' });
  const resetToken = crypto.randomBytes(32).toString('hex');
  try {
    const user = await User.findOne({ email: validation.data.email.toLowerCase() }).select('+passwordResetTokenHash +passwordResetExpiresAt');
    if (user) {
      user.passwordResetTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await user.save();
    }
    const response = { message: 'If an account matches that email, password reset instructions are available.' };
    if (process.env.NODE_ENV !== 'production') response.developmentResetToken = resetToken;
    return res.json(response);
  } catch (error) { return next(error); }
});

router.post('/reset-password', async (req, res, next) => {
  const validation = resetPasswordSchema.safeParse(req.body);
  if (!validation.success) return res.status(400).json({ error: 'Reset token or password is invalid.' });
  const tokenHash = crypto.createHash('sha256').update(validation.data.token).digest('hex');
  try {
    // Atomically consume the token before changing the password. Concurrent
    // submissions cannot both use the same reset token.
    const user = await User.findOneAndUpdate(
      { passwordResetTokenHash: tokenHash, passwordResetExpiresAt: { $gt: new Date() } },
      { $unset: { passwordResetTokenHash: 1, passwordResetExpiresAt: 1 } },
      { new: true },
    ).select('+password');
    if (!user) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
    user.password = validation.data.password;
    await user.save();
    res.clearCookie('creditwise_token', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' });
    return res.json({ message: 'Your password has been reset. Please log in.' });
  } catch (error) { return next(error); }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ error: 'Your session is invalid or has expired.' });
    return res.json({ user: publicUser(user) });
  } catch (error) { return next(error); }
});

module.exports = router;
