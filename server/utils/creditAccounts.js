const { z } = require('zod');

const ACCOUNT_TYPES = ['Credit Card', 'Personal Loan', 'Home Loan', 'Auto Loan', 'Other'];
const MAX_ACCOUNTS_PER_PROFILE = 30;
const round2 = (value) => Number(value.toFixed(2));
const isCreditCardType = (type) => type === 'Credit Card';
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const utilizationBand = (utilization) => {
  if (utilization === null || !Number.isFinite(utilization)) return 'unavailable';
  if (utilization >= 75) return 'high';
  if (utilization >= 30) return 'medium';
  return 'low';
};

const optionalWholeRupee = (fieldLabel) => z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.number({ invalid_type_error: `${fieldLabel} must be a valid number.` })
    .finite(`${fieldLabel} must be a valid number.`)
    .nonnegative(`${fieldLabel} cannot be negative.`)
    .int(`${fieldLabel} must be whole rupees only (no decimals).`)
    .optional()
);

const optionalInterestRate = z.preprocess(
  (val) => (val === '' || val === null ? undefined : val),
  z.number({ invalid_type_error: 'Interest rate must be a valid number.' })
    .finite('Interest rate must be a valid number.')
    .nonnegative('Interest rate cannot be negative.')
    .max(100, 'Interest rate cannot exceed 100%.')
    .optional()
);

const accountInputSchema = z.object({
  _id: z.string().trim().min(1).max(64).optional(),
  name: z.string({ required_error: 'Account name is required.' })
    .trim()
    .min(1, 'Account name is required.')
    .max(80, 'Account name must be 80 characters or fewer.'),
  type: z.enum(ACCOUNT_TYPES, {
    errorMap: () => ({ message: `Account type must be one of: ${ACCOUNT_TYPES.join(', ')}.` }),
  }),
  creditLimit: optionalWholeRupee('Credit limit'),
  outstandingBalance: z.number({
    required_error: 'Outstanding balance is required.',
    invalid_type_error: 'Outstanding balance must be a valid number.',
  })
    .finite('Outstanding balance must be a valid number.')
    .nonnegative('Outstanding balance cannot be negative.')
    .int('Outstanding balance must be whole rupees only (no decimals).'),
  interestRatePct: optionalInterestRate,
}).strict().superRefine((account, ctx) => {
  if (isCreditCardType(account.type)) {
    if (!isFiniteNumber(account.creditLimit) || account.creditLimit <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['creditLimit'],
        message: 'Credit limit greater than ₹0 is required for credit cards.',
      });
    } else if (account.outstandingBalance > account.creditLimit) {
      ctx.addIssue({
        code: 'custom',
        path: ['outstandingBalance'],
        message: 'Credit card balance cannot exceed its credit limit.',
      });
    }
  }
});

const sanitizeAccountRecord = (account) => {
  const base = {
    ...(account._id ? { _id: String(account._id) } : {}),
    name: account.name.trim(),
    type: account.type,
    outstandingBalance: round2(account.outstandingBalance),
  };

  if (isCreditCardType(account.type) && isFiniteNumber(account.creditLimit)) {
    base.creditLimit = round2(account.creditLimit);
  } else if (isFiniteNumber(account.creditLimit) && account.creditLimit > 0) {
    // Allow optional recorded limit for informational display without affecting utilization.
    base.creditLimit = round2(account.creditLimit);
  }

  if (isFiniteNumber(account.interestRatePct)) {
    base.interestRatePct = round2(account.interestRatePct);
  }

  return base;
};

const accountKey = (account) => `${String(account.name || '').trim().toLowerCase()}|${account.type}`;

const findDuplicateAccountIndex = (accounts) => {
  const seen = new Set();
  for (let i = 0; i < accounts.length; i += 1) {
    const key = accountKey(accounts[i]);
    if (seen.has(key)) return i;
    seen.add(key);
  }
  return -1;
};

const accountsArraySchema = z.array(accountInputSchema, {
  invalid_type_error: 'Accounts must be a list of credit accounts.',
}).max(MAX_ACCOUNTS_PER_PROFILE, `You can add up to ${MAX_ACCOUNTS_PER_PROFILE} accounts.`)
  .superRefine((accounts, ctx) => {
    const dupIndex = findDuplicateAccountIndex(accounts);
    if (dupIndex !== -1) {
      ctx.addIssue({
        code: 'custom',
        path: [dupIndex, 'name'],
        message: `Duplicate account "${accounts[dupIndex].name}" (${accounts[dupIndex].type}). Use a distinct name or edit the existing entry.`,
      });
    }
  });

const normalizeRawAccount = (raw) => {
  const obj = typeof raw?.toObject === 'function' ? raw.toObject() : raw;
  return {
    ...(obj._id ? { _id: String(obj._id) } : {}),
    name: String(obj.name || '').trim(),
    type: ACCOUNT_TYPES.includes(obj.type) ? obj.type : 'Other',
    creditLimit: isFiniteNumber(obj.creditLimit) ? obj.creditLimit : null,
    outstandingBalance: isFiniteNumber(obj.outstandingBalance) ? obj.outstandingBalance : 0,
    interestRatePct: isFiniteNumber(obj.interestRatePct) ? obj.interestRatePct : null,
  };
};

/**
 * Safely converts a legacy combined profile (totalCreditLimit + outstandingBalance)
 * into a creditAccounts array without inventing rates or discarding balances.
 */
const buildLegacyAccounts = (profile) => {
  const limit = Number(profile?.totalCreditLimit);
  const balance = Number(profile?.outstandingBalance);
  const hasLimit = Number.isFinite(limit) && limit > 0;
  const hasBalance = Number.isFinite(balance) && balance > 0;

  if (!hasLimit && !hasBalance) return [];

  if (hasLimit) {
    return [{
      name: 'Migrated credit account',
      type: 'Credit Card',
      creditLimit: limit,
      outstandingBalance: Math.max(0, Number.isFinite(balance) ? balance : 0),
    }];
  }

  return [{
    name: 'Migrated balance',
    type: 'Other',
    outstandingBalance: balance,
  }];
};

const getEffectiveAccounts = (profile) => {
  if (Array.isArray(profile?.creditAccounts)) {
    return profile.creditAccounts.map(normalizeRawAccount);
  }
  return buildLegacyAccounts(profile).map(normalizeRawAccount);
};

const needsLegacyMigration = (profile) => !Array.isArray(profile?.creditAccounts);

/**
 * Computes account-level details and aggregate credit-card vs total-debt metrics.
 * Loans and 'Other' accounts are strictly excluded from credit-card utilization and available revolving credit.
 */
const calculateAccountSummary = (rawAccounts = []) => {
  const accounts = rawAccounts.map((entry) => {
    const acct = normalizeRawAccount(entry);
    const isCard = isCreditCardType(acct.type);
    const limit = isCard && isFiniteNumber(acct.creditLimit) && acct.creditLimit > 0 ? round2(acct.creditLimit) : null;
    const balance = round2(Math.max(0, acct.outstandingBalance));
    const utilizationPct = isCard && limit !== null ? round2((balance / limit) * 100) : null;
    const availableCredit = isCard && limit !== null ? round2(Math.max(0, limit - balance)) : null;

    return {
      _id: acct._id || null,
      name: acct.name,
      type: acct.type,
      isCreditCard: isCard,
      creditLimit: isCard ? limit : acct.creditLimit,
      outstandingBalance: balance,
      interestRatePct: acct.interestRatePct,
      utilizationPct,
      utilizationBand: isCard ? utilizationBand(utilizationPct) : null,
      availableCredit,
    };
  });

  const creditCards = accounts.filter((a) => a.isCreditCard);
  const nonCards = accounts.filter((a) => !a.isCreditCard);

  const totalCardBalance = round2(creditCards.reduce((sum, a) => sum + a.outstandingBalance, 0));
  const totalCardLimit = round2(creditCards.reduce((sum, a) => sum + (a.creditLimit || 0), 0));
  const totalLoanBalance = round2(nonCards.reduce((sum, a) => sum + a.outstandingBalance, 0));
  const totalOutstandingDebt = round2(totalCardBalance + totalLoanBalance);

  const combinedCardUtilization = totalCardLimit > 0
    ? round2((totalCardBalance / totalCardLimit) * 100)
    : null;
  const availableRevolvingCredit = totalCardLimit > 0
    ? round2(Math.max(0, totalCardLimit - totalCardBalance))
    : 0;

  const balanceToReach30Pct = totalCardLimit > 0 ? round2(totalCardLimit * 0.3) : null;
  const paymentToReach30Pct = balanceToReach30Pct !== null
    ? round2(Math.max(0, totalCardBalance - balanceToReach30Pct))
    : null;

  return {
    accounts,
    creditCardCount: creditCards.length,
    loanCount: nonCards.length,
    totalAccountCount: accounts.length,
    totalCardBalance,
    totalCardLimit,
    combinedCardUtilization,
    combinedCardUtilizationBand: utilizationBand(combinedCardUtilization),
    availableRevolvingCredit,
    totalLoanBalance,
    totalOutstandingDebt,
    balanceToReach30Pct,
    paymentToReach30Pct,
  };
};

/**
 * Computes synced legacy-compatible scalar fields from a creditAccounts array.
 * totalCreditLimit & outstandingBalance reflect Credit Card totals ONLY so legacy utilization math stays accurate.
 */
const deriveLegacyTotalsFromAccounts = (rawAccounts = []) => {
  const summary = calculateAccountSummary(rawAccounts);
  return {
    totalCreditLimit: summary.totalCardLimit,
    outstandingBalance: summary.totalCardBalance,
    activeCreditAccounts: summary.totalAccountCount,
  };
};

module.exports = {
  ACCOUNT_TYPES,
  MAX_ACCOUNTS_PER_PROFILE,
  isCreditCardType,
  utilizationBand,
  accountInputSchema,
  accountsArraySchema,
  sanitizeAccountRecord,
  findDuplicateAccountIndex,
  accountKey,
  buildLegacyAccounts,
  getEffectiveAccounts,
  needsLegacyMigration,
  calculateAccountSummary,
  deriveLegacyTotalsFromAccounts,
};
