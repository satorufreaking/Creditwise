const express = require('express');
const { z } = require('zod');
const CreditProfile = require('../models/CreditProfile');
const requireAuth = require('../middleware/auth');
const { buildCreditProfileAnalysis } = require('../utils/creditProfileAnalysis');

const router = express.Router();
router.use(requireAuth);

const profileSchema = z.object({
  monthlyIncome: z.number().finite().positive(),
  totalCreditLimit: z.number().finite().nonnegative(),
  outstandingBalance: z.number().finite().nonnegative(),
  missedPaymentsLast12Months: z.number().int().nonnegative(),
  activeCreditAccounts: z.number().int().nonnegative(),
  recentCreditApplications: z.number().int().nonnegative(),
}).strict().superRefine((profile, context) => {
  if (profile.outstandingBalance > profile.totalCreditLimit && profile.totalCreditLimit > 0) {
    context.addIssue({
      code: 'custom',
      path: ['outstandingBalance'],
      message: 'outstandingBalance cannot exceed totalCreditLimit.',
    });
  }
});

const formatProfile = (profile) => ({
  profile,
  analysis: buildCreditProfileAnalysis(profile),
});

router.post('/', async (req, res, next) => {
  const validation = profileSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      error: 'Invalid credit profile input.',
      details: validation.error.issues.map(({ path, message }) => ({ field: path.join('.'), message })),
    });
  }

  try {
    const profile = await CreditProfile.create({ ...validation.data, user: req.user.id });
    return res.status(201).json(formatProfile(profile));
  } catch (error) {
    return next(error);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const profile = await CreditProfile.findOne({ user: req.user.id }).sort({ createdAt: -1 });

    if (!profile) {
      return res.status(404).json({ error: 'No credit profile has been created yet.' });
    }

    return res.json(formatProfile(profile));
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
