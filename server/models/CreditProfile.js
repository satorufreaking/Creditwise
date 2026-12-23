const mongoose = require('mongoose');

const creditProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    monthlyIncome: {
      type: Number,
      required: true,
      min: [0.01, 'monthlyIncome must be greater than 0.'],
    },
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
  },
  { timestamps: true }
);

module.exports = mongoose.model('CreditProfile', creditProfileSchema);
