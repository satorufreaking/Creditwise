const mongoose = require('mongoose');
const { ACCOUNT_TYPES } = require('../utils/creditAccounts');

const creditAccountSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: [80, 'Account name must be 80 characters or fewer.'],
    },
    type: {
      type: String,
      required: true,
      enum: ACCOUNT_TYPES,
    },
    creditLimit: {
      type: Number,
      min: [0, 'creditLimit cannot be negative.'],
    },
    outstandingBalance: {
      type: Number,
      required: true,
      min: [0, 'outstandingBalance cannot be negative.'],
    },
    interestRatePct: {
      type: Number,
      min: [0, 'interestRatePct cannot be negative.'],
      max: [100, 'interestRatePct cannot exceed 100.'],
    },
  },
  { _id: true }
);

const creditProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    monthlyIncome: {
      type: Number,
      required: true,
      min: [0.01, 'monthlyIncome must be greater than 0.'],
    },
    // Multi-account list (undefined on legacy profiles until migrated once).
    creditAccounts: {
      type: [creditAccountSchema],
      default: undefined,
    },
    migratedFromLegacy: {
      type: Boolean,
      default: false,
    },
    // Derived/legacy-compatible credit card totals (loans excluded from credit-card utilization).
    totalCreditLimit: {
      type: Number,
      required: true,
      min: [0, 'totalCreditLimit cannot be negative.'],
    },
    outstandingBalance: {
      type: Number,
      required: true,
      min: [0, 'outstandingBalance cannot be negative.'],
    },
    missedPaymentsLast12Months: {
      type: Number,
      required: true,
      min: [0, 'missedPaymentsLast12Months cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'missedPaymentsLast12Months must be a whole number.',
      },
    },
    activeCreditAccounts: {
      type: Number,
      required: true,
      min: [0, 'activeCreditAccounts cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'activeCreditAccounts must be a whole number.',
      },
    },
    recentCreditApplications: {
      type: Number,
      required: true,
      min: [0, 'recentCreditApplications cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'recentCreditApplications must be a whole number.',
      },
    },
    // Optional Stage 4 budget fields (intentionally no default: 0 so missing values are never treated as zero).
    monthlyExpenses: {
      type: Number,
      min: [0, 'monthlyExpenses cannot be negative.'],
    },
    monthlyEMIPayments: {
      type: Number,
      min: [0, 'monthlyEMIPayments cannot be negative.'],
    },
    monthlySavings: {
      type: Number,
      min: [0, 'monthlySavings cannot be negative.'],
    },
    financialGoal: {
      type: String,
      trim: true,
      maxlength: 120,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CreditProfile', creditProfileSchema);
