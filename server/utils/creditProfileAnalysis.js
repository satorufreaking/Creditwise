const buildCreditProfileAnalysis = (profile) => {
  const totalCreditLimit = profile.totalCreditLimit;
  const outstandingBalance = profile.outstandingBalance;
  const creditUtilization = totalCreditLimit > 0
    ? Number(((outstandingBalance / totalCreditLimit) * 100).toFixed(2))
    : null;

  const riskIndicators = [];
  const suggestions = [];

  if (creditUtilization === null) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Credit utilization',
      reason: 'Utilization is unavailable because the total credit limit is zero.',
    });
    suggestions.push('Add a credit limit only when it accurately reflects an active account.');
  } else if (creditUtilization >= 75) {
    riskIndicators.push({
      level: 'high',
      factor: 'Credit utilization',
      reason: `Your outstanding balance uses ${creditUtilization}% of your total credit limit (75% or more is high).`,
    });
    suggestions.push('Consider reducing outstanding balances to keep utilization below 30% when possible.');
  } else if (creditUtilization >= 30) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Credit utilization',
      reason: `Your outstanding balance uses ${creditUtilization}% of your total credit limit (30% to 74.99% is moderate).`,
    });
    suggestions.push('Paying down balances could lower your credit utilization.');
  } else {
    riskIndicators.push({
      level: 'low',
      factor: 'Credit utilization',
      reason: `Your outstanding balance uses ${creditUtilization}% of your total credit limit (below 30% is lower risk in this rule).`,
    });
  }

  if (profile.missedPaymentsLast12Months >= 3) {
    riskIndicators.push({
      level: 'high',
      factor: 'Payment history',
      reason: `${profile.missedPaymentsLast12Months} missed payments in the last 12 months is high risk in this rule.`,
    });
    suggestions.push('Set up payment reminders or autopay to avoid future missed payments.');
  } else if (profile.missedPaymentsLast12Months > 0) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Payment history',
      reason: `${profile.missedPaymentsLast12Months} missed payment(s) in the last 12 months is a caution signal in this rule.`,
    });
    suggestions.push('Make every upcoming payment on time to strengthen your payment history over time.');
  } else {
    riskIndicators.push({
      level: 'low',
      factor: 'Payment history',
      reason: 'No missed payments were reported in the last 12 months.',
    });
  }

  if (profile.recentCreditApplications >= 5) {
    riskIndicators.push({
      level: 'high',
      factor: 'Recent applications',
      reason: `${profile.recentCreditApplications} recent credit applications is high in this rule.`,
    });
    suggestions.push('Avoid submitting additional credit applications unless they are necessary.');
  } else if (profile.recentCreditApplications >= 3) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Recent applications',
      reason: `${profile.recentCreditApplications} recent credit applications is a caution signal in this rule.`,
    });
    suggestions.push('Space out new credit applications where practical.');
  } else {
    riskIndicators.push({
      level: 'low',
      factor: 'Recent applications',
      reason: 'Fewer than three recent credit applications were reported.',
    });
  }

  if (profile.activeCreditAccounts === 0) {
    suggestions.push('Review your credit report to ensure all active accounts are accurately represented.');
  }

  return {
    creditUtilization,
    riskIndicators,
    suggestions,
    disclaimer: 'This is transparent rule-based guidance, not an official CIBIL score or a guarantee of score improvement.',
  };
};

module.exports = { buildCreditProfileAnalysis };
