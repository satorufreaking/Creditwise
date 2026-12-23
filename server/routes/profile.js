const express = require('express');
const mongoose = require('mongoose');
const { z } = require('zod');
const CreditProfile = require('../models/CreditProfile');
const requireAuth = require('../middleware/auth');
const { getStorageMode } = require('../config/db');
const memoryStore = require('../utils/memoryStore');
const { buildCreditProfileAnalysis } = require('../utils/creditProfileAnalysis');
const { simulateDebtRepayment } = require('../utils/debtSimulator');
const {
  MAX_ACCOUNTS_PER_PROFILE,
  accountInputSchema,
  accountsArraySchema,
  sanitizeAccountRecord,
  accountKey,
  buildLegacyAccounts,
  needsLegacyMigration,
  deriveLegacyTotalsFromAccounts,
} = require('../utils/creditAccounts');

const router = express.Router();
router.use(requireAuth);

const optionalWholeRupee = (label) => z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.number().finite().nonnegative(`${label} cannot be negative.`).int(`${label} must be whole rupees only (no decimals).`).optional()
);

const optionalGoal = z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.string().trim().max(120).optional()
);

const profileSchema = z.object({
  monthlyIncome: z.number().finite().positive('Monthly income must be greater than ₹0.').int('Monthly income must be whole rupees only (no decimals).'),
  accounts: accountsArraySchema.optional(),
  // Legacy combined inputs kept optional for backward compatibility.
  totalCreditLimit: z.number().finite().nonnegative('totalCreditLimit cannot be negative.').int('totalCreditLimit must be whole rupees only (no decimals).').optional(),
  outstandingBalance: z.number().finite().nonnegative('outstandingBalance cannot be negative.').int('outstandingBalance must be whole rupees only (no decimals).').optional(),
  missedPaymentsLast12Months: z.number().int().nonnegative(),
  activeCreditAccounts: z.number().int().nonnegative().optional(),
  recentCreditApplications: z.number().int().nonnegative(),
  monthlyExpenses: optionalWholeRupee('Monthly expenses'),
  monthlyEMIPayments: optionalWholeRupee('Monthly EMI payments'),
  monthlySavings: optionalWholeRupee('Monthly savings'),
  financialGoal: optionalGoal,
}).strict().superRefine((profile, context) => {
  const hasAccounts = Array.isArray(profile.accounts);
  if (!hasAccounts) {
    if (profile.totalCreditLimit === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['totalCreditLimit'],
        message: 'Provide credit accounts or a legacy totalCreditLimit.',
      });
    }
    if (profile.outstandingBalance === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['outstandingBalance'],
        message: 'Provide credit accounts or a legacy outstandingBalance.',
      });
    }
    if (
      profile.totalCreditLimit !== undefined &&
      profile.outstandingBalance !== undefined &&
      profile.outstandingBalance > profile.totalCreditLimit &&
      profile.totalCreditLimit > 0
    ) {
      context.addIssue({
        code: 'custom',
        path: ['outstandingBalance'],
        message: 'outstandingBalance cannot exceed totalCreditLimit.',
      });
    }
  }
});

const debtSimulationSchema = z.object({
  outstandingDebt: z.number().finite().positive('Enter an outstanding debt greater than 0.').int('Outstanding debt must be whole rupees only (no decimals).'),
  annualInterestRatePct: z.number().finite().nonnegative('Interest rate cannot be negative.').max(100, 'Interest rate seems unusually high (max 100%).'),
  monthlyRepayment: z.number().finite().positive('Enter a monthly repayment greater than 0.').int('Monthly repayment must be whole rupees only (no decimals).'),
  extraMonthlyPayment: z.number().finite().nonnegative('Additional payment cannot be negative.').int('Additional monthly payment must be whole rupees only (no decimals).').optional().default(0),
}).strict();

const dbUnavailable = (res) => res.status(503).json({
  error: 'Database is currently unavailable. Your changes were not saved.',
  code: 'DATABASE_UNAVAILABLE',
});

const formatValidationError = (error, message) => ({
  error: message,
  details: error.issues.map(({ path, message: issueMessage }) => ({
    field: path.join('.') || 'body',
    message: issueMessage,
  })),
});

const isValidAccountId = (id, mode) => (
  mode === 'mongo'
    ? mongoose.Types.ObjectId.isValid(id)
    : typeof id === 'string' && /^[a-f0-9]{16,32}$/i.test(id)
);

const toPlainAccounts = (profile) => (
  Array.isArray(profile?.creditAccounts)
    ? profile.creditAccounts.map((a) => (typeof a?.toObject === 'function' ? a.toObject() : { ...a }))
    : []
);

const formatProfile = (profile) => ({
  profile,
  analysis: buildCreditProfileAnalysis(profile),
});

const fetchAndMigrateLatestProfile = async (userId, mode) => {
  const profile = mode === 'mongo'
    ? await CreditProfile.findOne({ user: userId }).sort({ createdAt: -1 })
    : await memoryStore.findLatestProfileByUser(userId);

  if (!profile) return null;

  // One-time safe migration for legacy profiles that predate creditAccounts.
  if (needsLegacyMigration(profile)) {
    const migratedAccounts = buildLegacyAccounts(profile);
    const derivedTotals = deriveLegacyTotalsFromAccounts(migratedAccounts);
    const updates = {
      creditAccounts: migratedAccounts,
      migratedFromLegacy: migratedAccounts.length > 0,
      ...derivedTotals,
    };

    if (mode === 'mongo') {
      const migrated = await CreditProfile.findOneAndUpdate(
        { _id: profile._id, user: userId },
        { $set: updates },
        { new: true }
      );
      return migrated || profile;
    }
    const migrated = await memoryStore.updateProfile(profile._id, userId, updates);
    return migrated || profile;
  }

  return profile;
};

router.post('/', async (req, res, next) => {
  const validation = profileSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json(formatValidationError(validation.error, 'Invalid credit profile input.'));
  }

  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  const raw = validation.data;
  const usingAccounts = Array.isArray(raw.accounts);

  // Strip undefined optional fields so missing budget inputs are never stored as 0 or null.
  const cleanData = {
    monthlyIncome: raw.monthlyIncome,
    missedPaymentsLast12Months: raw.missedPaymentsLast12Months,
    recentCreditApplications: raw.recentCreditApplications,
    ...(raw.monthlyExpenses !== undefined ? { monthlyExpenses: raw.monthlyExpenses } : {}),
    ...(raw.monthlyEMIPayments !== undefined ? { monthlyEMIPayments: raw.monthlyEMIPayments } : {}),
    ...(raw.monthlySavings !== undefined ? { monthlySavings: raw.monthlySavings } : {}),
    ...(raw.financialGoal !== undefined ? { financialGoal: raw.financialGoal } : {}),
  };

  if (usingAccounts) {
    const sanitizedAccounts = raw.accounts.map((acct) => {
      const cleaned = sanitizeAccountRecord(acct);
      // Drop client-supplied _id when creating a fresh document unless it's valid for the storage mode.
      if (cleaned._id && !isValidAccountId(cleaned._id, mode)) {
        delete cleaned._id;
      }
      return cleaned;
    });
    const derived = deriveLegacyTotalsFromAccounts(sanitizedAccounts);
    cleanData.creditAccounts = sanitizedAccounts;
    cleanData.migratedFromLegacy = false;
    cleanData.totalCreditLimit = derived.totalCreditLimit;
    cleanData.outstandingBalance = derived.outstandingBalance;
    cleanData.activeCreditAccounts = derived.activeCreditAccounts;
  } else {
    const legacyAccounts = buildLegacyAccounts(raw);
    cleanData.creditAccounts = legacyAccounts;
    cleanData.migratedFromLegacy = legacyAccounts.length > 0;
    cleanData.totalCreditLimit = raw.totalCreditLimit;
    cleanData.outstandingBalance = raw.outstandingBalance;
    cleanData.activeCreditAccounts = raw.activeCreditAccounts ?? legacyAccounts.length;
  }

  try {
    const profile = mode === 'mongo'
      ? await CreditProfile.create({ ...cleanData, user: req.user.id })
      : await memoryStore.createProfile({ ...cleanData, user: req.user.id });
    return res.status(201).json(formatProfile(profile));
  } catch (error) {
    return next(error);
  }
});

router.get('/', async (req, res, next) => {
  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  try {
    const profile = await fetchAndMigrateLatestProfile(req.user.id, mode);

    if (!profile) {
      return res.status(404).json({ error: 'No credit profile has been created yet.' });
    }

    return res.json(formatProfile(profile));
  } catch (error) {
    return next(error);
  }
});

// Add a single credit account to the authenticated user's latest profile.
router.post('/accounts', async (req, res, next) => {
  const validation = accountInputSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json(formatValidationError(validation.error, 'Invalid credit account details.'));
  }

  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  try {
    const profile = await fetchAndMigrateLatestProfile(req.user.id, mode);
    if (!profile) {
      return res.status(404).json({ error: 'Create your credit profile before adding individual accounts.' });
    }

    const existing = toPlainAccounts(profile);
    if (existing.length >= MAX_ACCOUNTS_PER_PROFILE) {
      return res.status(400).json({ error: `You can add up to ${MAX_ACCOUNTS_PER_PROFILE} accounts.` });
    }

    const candidate = sanitizeAccountRecord(validation.data);
    delete candidate._id;

    if (existing.some((acct) => accountKey(acct) === accountKey(candidate))) {
      return res.status(400).json({
        error: `An account named "${candidate.name}" (${candidate.type}) already exists.`,
        details: [{ field: 'name', message: `Duplicate account "${candidate.name}" (${candidate.type}).` }],
      });
    }

    const nextAccounts = [...existing, candidate];
    const derived = deriveLegacyTotalsFromAccounts(nextAccounts);
    const updates = {
      creditAccounts: nextAccounts,
      migratedFromLegacy: false,
      ...derived,
    };

    const updated = mode === 'mongo'
      ? await CreditProfile.findOneAndUpdate(
        { _id: profile._id, user: req.user.id },
        { $set: updates },
        { new: true, runValidators: true }
      )
      : await memoryStore.updateProfile(profile._id, req.user.id, updates);

    return res.status(201).json(formatProfile(updated));
  } catch (error) {
    return next(error);
  }
});

// Edit an existing credit account on the authenticated user's latest profile.
router.put('/accounts/:accountId', async (req, res, next) => {
  const validation = accountInputSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json(formatValidationError(validation.error, 'Invalid credit account details.'));
  }

  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  const { accountId } = req.params;
  if (!isValidAccountId(accountId, mode)) {
    return res.status(404).json({ error: 'Account not found.' });
  }

  try {
    const profile = await fetchAndMigrateLatestProfile(req.user.id, mode);
    if (!profile) {
      return res.status(404).json({ error: 'No credit profile found.' });
    }

    const existing = toPlainAccounts(profile);
    const targetIndex = existing.findIndex((acct) => String(acct._id) === String(accountId));
    if (targetIndex === -1) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const candidate = sanitizeAccountRecord(validation.data);
    candidate._id = existing[targetIndex]._id;

    const hasDuplicate = existing.some(
      (acct, idx) => idx !== targetIndex && accountKey(acct) === accountKey(candidate)
    );
    if (hasDuplicate) {
      return res.status(400).json({
        error: `Another account named "${candidate.name}" (${candidate.type}) already exists.`,
        details: [{ field: 'name', message: `Duplicate account "${candidate.name}" (${candidate.type}).` }],
      });
    }

    const nextAccounts = existing.map((acct, idx) => (idx === targetIndex ? candidate : acct));
    const derived = deriveLegacyTotalsFromAccounts(nextAccounts);
    const updates = {
      creditAccounts: nextAccounts,
      migratedFromLegacy: false,
      ...derived,
    };

    const updated = mode === 'mongo'
      ? await CreditProfile.findOneAndUpdate(
        { _id: profile._id, user: req.user.id },
        { $set: updates },
        { new: true, runValidators: true }
      )
      : await memoryStore.updateProfile(profile._id, req.user.id, updates);

    return res.json(formatProfile(updated));
  } catch (error) {
    return next(error);
  }
});

// Delete a credit account from the authenticated user's latest profile.
router.delete('/accounts/:accountId', async (req, res, next) => {
  const mode = getStorageMode();
  if (mode === 'unavailable') return dbUnavailable(res);

  const { accountId } = req.params;
  if (!isValidAccountId(accountId, mode)) {
    return res.status(404).json({ error: 'Account not found.' });
  }

  try {
    const profile = await fetchAndMigrateLatestProfile(req.user.id, mode);
    if (!profile) {
      return res.status(404).json({ error: 'No credit profile found.' });
    }

    const existing = toPlainAccounts(profile);
    const nextAccounts = existing.filter((acct) => String(acct._id) !== String(accountId));
    if (nextAccounts.length === existing.length) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const derived = deriveLegacyTotalsFromAccounts(nextAccounts);
    const updates = {
      creditAccounts: nextAccounts,
      migratedFromLegacy: false,
      ...derived,
    };

    const updated = mode === 'mongo'
      ? await CreditProfile.findOneAndUpdate(
        { _id: profile._id, user: req.user.id },
        { $set: updates },
        { new: true, runValidators: true }
      )
      : await memoryStore.updateProfile(profile._id, req.user.id, updates);

    return res.json(formatProfile(updated));
  } catch (error) {
    return next(error);
  }
});

router.post('/simulate-debt', (req, res) => {
  const validation = debtSimulationSchema.safeParse(req.body);
  if (!validation.success) {
    return res.status(400).json(formatValidationError(validation.error, 'Invalid debt simulation input.'));
  }

  const result = simulateDebtRepayment(validation.data);
  return res.json(result);
});

module.exports = router;
