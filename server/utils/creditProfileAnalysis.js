const { getEffectiveAccounts, calculateAccountSummary } = require('./creditAccounts');

const round2 = (value) => Number(value.toFixed(2));
const isProvidedNumber = (value) => typeof value === 'number' && Number.isFinite(value);

const buildBudgetAnalysis = (profile) => {
  const monthlyIncome = Number(profile.monthlyIncome);
  const monthlyExpenses = isProvidedNumber(profile.monthlyExpenses) ? profile.monthlyExpenses : null;
  const monthlyEMIPayments = isProvidedNumber(profile.monthlyEMIPayments) ? profile.monthlyEMIPayments : null;
  const monthlySavings = isProvidedNumber(profile.monthlySavings) ? profile.monthlySavings : null;
  const financialGoal = typeof profile.financialGoal === 'string' && profile.financialGoal.trim()
    ? profile.financialGoal.trim()
    : null;

  // Never treat missing expenses or EMIs as zero.
  const hasExpenses = monthlyExpenses !== null;
  const hasEMIs = monthlyEMIPayments !== null;
  const hasBudgetInputs = hasExpenses && hasEMIs;

  const monthlyDisposableIncome = hasBudgetInputs
    ? round2(monthlyIncome - monthlyExpenses - monthlyEMIPayments)
    : null;

  const remainingMonthlyCashFlow = monthlyDisposableIncome !== null
    ? round2(monthlySavings !== null ? monthlyDisposableIncome - monthlySavings : monthlyDisposableIncome)
    : null;

  const expenseToIncomeRatioPct = hasExpenses && monthlyIncome > 0
    ? round2((monthlyExpenses / monthlyIncome) * 100)
    : null;

  const emiToIncomeRatioPct = hasEMIs && monthlyIncome > 0
    ? round2((monthlyEMIPayments / monthlyIncome) * 100)
    : null;

  const savingsRatePct = monthlySavings !== null && monthlyIncome > 0
    ? round2((monthlySavings / monthlyIncome) * 100)
    : null;

  return {
    hasBudgetInputs,
    monthlyIncome,
    monthlyExpenses,
    monthlyEMIPayments,
    monthlySavings,
    financialGoal,
    monthlyDisposableIncome,
    remainingMonthlyCashFlow,
    expenseToIncomeRatioPct,
    emiToIncomeRatioPct,
    savingsRatePct,
  };
};

const buildCreditProfileAnalysis = (profile) => {
  const effectiveAccounts = getEffectiveAccounts(profile);
  const accountSummary = calculateAccountSummary(effectiveAccounts);
  const creditUtilization = accountSummary.combinedCardUtilization;
  const hasCards = accountSummary.creditCardCount > 0;
  const hasLoans = accountSummary.loanCount > 0;

  const riskIndicators = [];
  const suggestions = [];
  const structuredSuggestions = [];

  if (creditUtilization === null) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Credit utilization',
      reason: hasLoans
        ? 'No credit card accounts are recorded. Loans are excluded from credit card utilization.'
        : 'Utilization is unavailable because there is no credit card limit above ₹0.',
    });
    const text = hasLoans
      ? 'Add your active credit cards (with limits) if you want to track revolving utilization alongside your loans.'
      : 'Add a credit limit only when it accurately reflects an active credit card account.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'missing-limit',
      category: 'utilization',
      priority: 'medium',
      title: hasLoans ? 'Add credit cards to measure utilization' : 'Verify your credit card limits',
      detail: text,
      reason: hasLoans
        ? `${accountSummary.loanCount} loan/non-card account(s) tracked; utilization applies only to credit cards.`
        : 'Utilization cannot be calculated while total credit card limit is ₹0.',
    });
  } else if (creditUtilization >= 75) {
    riskIndicators.push({
      level: 'high',
      factor: 'Credit utilization',
      reason: `Your credit card balances use ${creditUtilization}% of your total card limit (75% or more is high).${hasLoans ? ' Loans are excluded.' : ''}`,
    });
    const text = 'Consider reducing credit card balances to keep combined utilization below 30% when possible.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'high-utilization',
      category: 'utilization',
      priority: 'high',
      title: 'Lower high credit card utilization',
      detail: text,
      reason: `Combined card utilization is ${creditUtilization}% (75% or higher is high risk in this rule).`,
    });
  } else if (creditUtilization >= 30) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Credit utilization',
      reason: `Your credit card balances use ${creditUtilization}% of your total card limit (30% to 74.99% is moderate).${hasLoans ? ' Loans are excluded.' : ''}`,
    });
    const text = 'Paying down credit card balances could lower your combined utilization.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'moderate-utilization',
      category: 'utilization',
      priority: 'medium',
      title: 'Trim card utilization toward 30%',
      detail: text,
      reason: `Combined card utilization is ${creditUtilization}% (30% to 74.99% is moderate).`,
    });
  } else {
    riskIndicators.push({
      level: 'low',
      factor: 'Credit utilization',
      reason: `Your credit card balances use ${creditUtilization}% of your total card limit (below 30% is lower risk in this rule).${hasLoans ? ' Loans are excluded.' : ''}`,
    });
  }

  // Flag individual high-utilization credit cards even if overall utilization looks calm.
  const highUtilCards = accountSummary.accounts
    .filter((a) => a.isCreditCard && a.utilizationPct !== null && a.utilizationPct >= 75)
    .sort((a, b) => b.utilizationPct - a.utilizationPct);

  if (highUtilCards.length > 0 && creditUtilization !== null && creditUtilization < 75) {
    const topCard = highUtilCards[0];
    const text = `Prioritize paying down ${topCard.name} (${topCard.utilizationPct}% used) even though your combined card utilization is ${creditUtilization}%.`;
    suggestions.push(text);
    structuredSuggestions.push({
      id: `high-card-${topCard._id || topCard.name.toLowerCase().replace(/\s+/g, '-')}`,
      category: 'utilization',
      priority: 'high',
      title: `High usage on ${topCard.name}`,
      detail: text,
      reason: `Individual card utilization is ${topCard.utilizationPct}% (75% or higher on a single card is elevated).`,
    });
  }

  if (profile.missedPaymentsLast12Months >= 3) {
    riskIndicators.push({
      level: 'high',
      factor: 'Payment history',
      reason: `${profile.missedPaymentsLast12Months} missed payments in the last 12 months is high risk in this rule.`,
    });
    const text = 'Set up payment reminders or autopay to avoid future missed payments.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'missed-payments-high',
      category: 'payments',
      priority: 'high',
      title: 'Protect every upcoming due date',
      detail: text,
      reason: `${profile.missedPaymentsLast12Months} missed payments reported in the last 12 months.`,
    });
  } else if (profile.missedPaymentsLast12Months > 0) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Payment history',
      reason: `${profile.missedPaymentsLast12Months} missed payment(s) in the last 12 months is a caution signal in this rule.`,
    });
    const text = 'Make every upcoming payment on time to strengthen your payment history over time.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'missed-payments-medium',
      category: 'payments',
      priority: 'medium',
      title: 'Keep future payments on time',
      detail: text,
      reason: `${profile.missedPaymentsLast12Months} missed payment(s) reported in the last 12 months.`,
    });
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
    const text = 'Avoid submitting additional credit applications unless they are necessary.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'applications-high',
      category: 'applications',
      priority: 'high',
      title: 'Pause new credit applications',
      detail: text,
      reason: `${profile.recentCreditApplications} recent applications reported.`,
    });
  } else if (profile.recentCreditApplications >= 3) {
    riskIndicators.push({
      level: 'medium',
      factor: 'Recent applications',
      reason: `${profile.recentCreditApplications} recent credit applications is a caution signal in this rule.`,
    });
    const text = 'Space out new credit applications where practical.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'applications-medium',
      category: 'applications',
      priority: 'medium',
      title: 'Space out credit requests',
      detail: text,
      reason: `${profile.recentCreditApplications} recent applications reported.`,
    });
  } else {
    riskIndicators.push({
      level: 'low',
      factor: 'Recent applications',
      reason: 'Fewer than three recent credit applications were reported.',
    });
  }

  if (!hasCards && !hasLoans && profile.activeCreditAccounts === 0) {
    suggestions.push('Review your credit report to ensure all active accounts are accurately represented.');
  }

  // Highlight highest-APR account with a positive balance when user supplied rates.
  const ratedDebtAccounts = accountSummary.accounts
    .filter((a) => a.outstandingBalance > 0 && typeof a.interestRatePct === 'number' && Number.isFinite(a.interestRatePct) && a.interestRatePct > 0)
    .sort((a, b) => b.interestRatePct - a.interestRatePct);

  if (ratedDebtAccounts.length >= 2) {
    const highest = ratedDebtAccounts[0];
    structuredSuggestions.push({
      id: 'highest-apr-focus',
      category: 'debt',
      priority: highest.interestRatePct >= 24 ? 'medium' : 'low',
      title: `Highest interest rate: ${highest.name}`,
      detail: `If you can afford extra payments beyond minimums, directing them toward ${highest.name} (${highest.interestRatePct}% APR) typically reduces total interest faster.`,
      reason: `Based on the ${ratedDebtAccounts.length} accounts where you provided an interest rate.`,
    });
  }

  const budgetAnalysis = buildBudgetAnalysis(profile);

  if (!budgetAnalysis.hasBudgetInputs) {
    const text = 'Add your monthly expenses and EMI payments in Profile to unlock disposable income and EMI burden analysis.';
    suggestions.push(text);
    structuredSuggestions.push({
      id: 'insufficient-budget-data',
      category: 'budget',
      priority: 'low',
      title: 'Complete your monthly budget details',
      detail: text,
      reason: 'Monthly expenses and/or EMI payments have not been entered yet (missing values are not assumed to be zero).',
    });
  } else {
    if (budgetAnalysis.emiToIncomeRatioPct >= 40) {
      const text = 'Your EMIs take a large share of your monthly income; prioritize reducing debt before taking on new loans.';
      suggestions.push(text);
      structuredSuggestions.push({
        id: 'high-emi-burden',
        category: 'budget',
        priority: 'high',
        title: 'Reduce high EMI burden',
        detail: text,
        reason: `EMI-to-income ratio is ${budgetAnalysis.emiToIncomeRatioPct}% (40% or higher is elevated in this rule).`,
      });
    } else if (budgetAnalysis.emiToIncomeRatioPct >= 30) {
      structuredSuggestions.push({
        id: 'moderate-emi-burden',
        category: 'budget',
        priority: 'medium',
        title: 'Monitor your EMI commitment',
        detail: 'Keep total EMIs from rising further while paying down existing balances.',
        reason: `EMI-to-income ratio is ${budgetAnalysis.emiToIncomeRatioPct}% (30% to 39.99% is moderate in this rule).`,
      });
    }

    if (budgetAnalysis.monthlyDisposableIncome < 0) {
      const text = 'Your reported expenses and EMIs exceed your monthly income. Review non-essential spending to close the monthly gap.';
      suggestions.push(text);
      structuredSuggestions.push({
        id: 'negative-disposable-income',
        category: 'budget',
        priority: 'high',
        title: 'Address negative cash flow',
        detail: text,
        reason: `Monthly disposable income is ₹${Math.abs(budgetAnalysis.monthlyDisposableIncome).toLocaleString('en-IN')} short of zero.`,
      });
    } else if (budgetAnalysis.monthlyIncome > 0 && (budgetAnalysis.monthlyDisposableIncome / budgetAnalysis.monthlyIncome) < 0.1) {
      const text = 'Your disposable income buffer is tight; building a small monthly surplus can reduce the risk of missed payments.';
      suggestions.push(text);
      structuredSuggestions.push({
        id: 'low-disposable-income',
        category: 'budget',
        priority: 'medium',
        title: 'Strengthen your monthly buffer',
        detail: text,
        reason: 'Disposable income is under 10% of reported monthly income.',
      });
    }
  }

  const priorityRank = { high: 0, medium: 1, low: 2 };
  structuredSuggestions.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);

  return {
    creditUtilization,
    accountSummary,
    riskIndicators,
    budgetAnalysis,
    suggestions,
    structuredSuggestions,
    disclaimer: 'This is transparent rule-based guidance, not an official CIBIL score or a guarantee of score improvement.',
  };
};

module.exports = { buildCreditProfileAnalysis, buildBudgetAnalysis };
