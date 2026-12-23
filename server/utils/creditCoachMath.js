const { getEffectiveAccounts, calculateAccountSummary, utilizationBand } = require('./creditAccounts');

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

const round2 = (value) => Number(value.toFixed(2));

const formatINR = (amount) => {
  if (!Number.isFinite(amount)) return 'Unavailable';
  return inrFormatter.format(round2(amount)).replace(/\.00$/, '');
};

const calculateUtilization = (balance, limit) => {
  if (!Number.isFinite(limit) || limit <= 0) return null;
  if (!Number.isFinite(balance) || balance < 0) return null;
  return round2((balance / limit) * 100);
};

const buildProfileSnapshot = (profile, analysis) => {
  const monthlyIncome = Number(profile.monthlyIncome);
  const summary = analysis?.accountSummary || calculateAccountSummary(getEffectiveAccounts(profile));
  const totalCreditLimit = summary.totalCardLimit;
  const outstandingBalance = summary.totalCardBalance;
  const totalLoanBalance = summary.totalLoanBalance;
  const totalOutstandingDebt = summary.totalOutstandingDebt;
  const missedPaymentsLast12Months = Number(profile.missedPaymentsLast12Months);
  const activeCreditAccounts = summary.totalAccountCount || Number(profile.activeCreditAccounts || 0);
  const recentCreditApplications = Number(profile.recentCreditApplications);

  const creditUtilization = analysis?.creditUtilization !== undefined
    ? analysis.creditUtilization
    : summary.combinedCardUtilization;

  const availableCredit = summary.availableRevolvingCredit;
  const balanceToReach30Pct = summary.balanceToReach30Pct;
  const paymentToReach30Pct = summary.paymentToReach30Pct;

  const balanceToReach10Pct = totalCreditLimit > 0 ? round2(totalCreditLimit * 0.1) : null;
  const paymentToReach10Pct = balanceToReach10Pct !== null
    ? round2(Math.max(0, outstandingBalance - balanceToReach10Pct))
    : null;

  const balanceToIncomeRatioPct = monthlyIncome > 0
    ? round2((totalOutstandingDebt / monthlyIncome) * 100)
    : null;

  const accounts = summary.accounts.map((acct) => ({
    name: acct.name,
    type: acct.type,
    isCreditCard: acct.isCreditCard,
    outstandingBalance: acct.outstandingBalance,
    outstandingBalanceFormatted: formatINR(acct.outstandingBalance),
    ...(acct.isCreditCard && acct.creditLimit !== null
      ? {
        creditLimit: acct.creditLimit,
        creditLimitFormatted: formatINR(acct.creditLimit),
        utilizationPct: acct.utilizationPct,
        availableCredit: acct.availableCredit,
      }
      : {}),
    ...(acct.interestRatePct !== null ? { interestRatePct: acct.interestRatePct } : {}),
  }));

  return {
    monthlyIncome,
    monthlyIncomeFormatted: formatINR(monthlyIncome),
    totalCreditLimit,
    totalCreditLimitFormatted: formatINR(totalCreditLimit),
    outstandingBalance,
    outstandingBalanceFormatted: formatINR(outstandingBalance),
    totalLoanBalance,
    totalLoanBalanceFormatted: formatINR(totalLoanBalance),
    totalOutstandingDebt,
    totalOutstandingDebtFormatted: formatINR(totalOutstandingDebt),
    availableCredit,
    availableCreditFormatted: formatINR(availableCredit),
    creditUtilization,
    creditUtilizationBand: utilizationBand(creditUtilization),
    creditCardCount: summary.creditCardCount,
    loanCount: summary.loanCount,
    accounts,
    balanceToReach30Pct,
    balanceToReach30PctFormatted: balanceToReach30Pct !== null ? formatINR(balanceToReach30Pct) : null,
    paymentToReach30Pct,
    paymentToReach30PctFormatted: paymentToReach30Pct !== null ? formatINR(paymentToReach30Pct) : null,
    balanceToReach10Pct,
    balanceToReach10PctFormatted: balanceToReach10Pct !== null ? formatINR(balanceToReach10Pct) : null,
    paymentToReach10Pct,
    paymentToReach10PctFormatted: paymentToReach10Pct !== null ? formatINR(paymentToReach10Pct) : null,
    balanceToIncomeRatioPct,
    missedPaymentsLast12Months,
    activeCreditAccounts,
    recentCreditApplications,
    riskIndicators: analysis?.riskIndicators ?? [],
    suggestions: analysis?.suggestions ?? [],
  };
};

const parseNumericToken = (rawNumber, unit) => {
  const cleaned = String(rawNumber).replace(/,/g, '').trim();
  const numeric = Number(cleaned);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;

  const normalizedUnit = (unit || '').toLowerCase();
  if (normalizedUnit === 'k' || normalizedUnit === 'thousand') return round2(numeric * 1000);
  if (normalizedUnit === 'lakh' || normalizedUnit === 'lakhs' || normalizedUnit === 'lac' || normalizedUnit === 'lacs') {
    return round2(numeric * 100000);
  }
  return round2(numeric);
};

// Regex patterns for extracting INR payment amounts while ignoring percentages,
// day counts ("30-day plan"), and account counts ("3 accounts").
const CURRENCY_AMOUNT_PATTERN = /(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k|thousand|lakhs?|lacs?)?\b/i;
const PAYMENT_VERB_AMOUNT_PATTERN = /\b(?:pay(?:ing|ment)?(?:\s+off|\s+down|\s+back)?|paid|repay(?:ing)?|clear(?:ing)?|reduce(?:\s+(?:it|my\s+balance|balance|debt))?\s+by|put|knock\s+off)\s+(?:another|an\s+additional|additional|extra|about|around|roughly|say|maybe|of)?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(k|thousand|lakhs?|lacs?)?\b(?!\s*(?:%|percent|days?|months?|years?|accounts?|cards?|applications?|inquiries|times))/i;
const ADDITIVE_PAYMENT_HINT = /\b(?:another|additional|extra|more|plus|on\s+top|then\s+pay|after\s+that|second\s+payment|also\s+pay)\b/i;
const FOLLOW_UP_PAYMENT_HINT = /\b(?:that\s+payment|after\s+paying|if\s+i\s+do\s+that|new\s+balance|new\s+utilization|that\s+amount)\b/i;

const extractPaymentAmount = (text) => {
  if (typeof text !== 'string' || !text.trim()) return null;

  const currencyMatch = text.match(CURRENCY_AMOUNT_PATTERN);
  if (currencyMatch) {
    return parseNumericToken(currencyMatch[1], currencyMatch[2]);
  }

  const verbMatch = text.match(PAYMENT_VERB_AMOUNT_PATTERN);
  if (verbMatch) {
    return parseNumericToken(verbMatch[1], verbMatch[2]);
  }

  return null;
};

const calculatePaymentScenario = (profile, paymentAmount, options = {}) => {
  const summary = calculateAccountSummary(getEffectiveAccounts(profile));
  const totalCreditLimit = summary.totalCardLimit;
  const savedBalance = summary.totalCardBalance;
  const baseBalance = Number.isFinite(options.baseBalance)
    ? round2(Math.max(0, options.baseBalance))
    : round2(Math.max(0, savedBalance));

  const requestedPayment = round2(Math.max(0, Number(paymentAmount)));
  const appliedPayment = round2(Math.min(requestedPayment, baseBalance));
  const excessPayment = round2(Math.max(0, requestedPayment - baseBalance));
  const newBalance = round2(Math.max(0, baseBalance - appliedPayment));
  const newAvailableCredit = totalCreditLimit > 0
    ? round2(Math.max(0, totalCreditLimit - newBalance))
    : 0;

  const currentUtilization = calculateUtilization(baseBalance, totalCreditLimit);
  const newUtilization = calculateUtilization(newBalance, totalCreditLimit);
  const utilizationDropPoints = currentUtilization !== null && newUtilization !== null
    ? round2(currentUtilization - newUtilization)
    : null;

  const target30Balance = totalCreditLimit > 0 ? round2(totalCreditLimit * 0.3) : null;
  const remainingToReach30Pct = target30Balance !== null
    ? round2(Math.max(0, newBalance - target30Balance))
    : null;

  return {
    label: options.label || 'single_payment_from_saved_balance',
    baseBalance,
    baseBalanceFormatted: formatINR(baseBalance),
    totalCreditLimit,
    totalCreditLimitFormatted: formatINR(totalCreditLimit),
    requestedPayment,
    requestedPaymentFormatted: formatINR(requestedPayment),
    appliedPayment,
    appliedPaymentFormatted: formatINR(appliedPayment),
    excessPayment,
    excessPaymentFormatted: formatINR(excessPayment),
    newBalance,
    newBalanceFormatted: formatINR(newBalance),
    newAvailableCredit,
    newAvailableCreditFormatted: formatINR(newAvailableCredit),
    currentUtilization,
    newUtilization,
    utilizationDropPoints,
    currentRiskBand: utilizationBand(currentUtilization),
    newRiskBand: utilizationBand(newUtilization),
    reachesBelow30Pct: newUtilization !== null ? newUtilization < 30 : null,
    remainingToReach30Pct,
    remainingToReach30PctFormatted: remainingToReach30Pct !== null ? formatINR(remainingToReach30Pct) : null,
    scoreGuarantee: false,
  };
};

const extractPaymentScenarios = (message, history, profile) => {
  const scenarios = [];
  const safeHistory = Array.isArray(history) ? history : [];

  const currentAmount = extractPaymentAmount(message);
  let priorUserAmount = null;
  for (let i = safeHistory.length - 1; i >= 0; i -= 1) {
    const turn = safeHistory[i];
    if (turn?.role === 'user') {
      const found = extractPaymentAmount(turn.content);
      if (found !== null) {
        priorUserAmount = found;
        break;
      }
    }
  }

  if (currentAmount !== null) {
    // Always include direct scenario against the verified saved balance.
    scenarios.push(calculatePaymentScenario(profile, currentAmount, {
      label: 'payment_from_saved_balance',
    }));

    // If the user explicitly asks about an additional payment after mentioning a prior payment,
    // also provide the exact cumulative scenario so Gemini never adds in its head.
    if (priorUserAmount !== null && ADDITIVE_PAYMENT_HINT.test(message)) {
      const cumulative = round2(priorUserAmount + currentAmount);
      const afterPrior = calculatePaymentScenario(profile, priorUserAmount, {
        label: 'prior_payment_from_saved_balance',
      });
      scenarios.push(calculatePaymentScenario(profile, currentAmount, {
        label: 'additional_payment_after_prior_payment',
        baseBalance: afterPrior.newBalance,
      }));
      scenarios.push(calculatePaymentScenario(profile, cumulative, {
        label: 'combined_total_payment_from_saved_balance',
      }));
    }
  } else if (priorUserAmount !== null && FOLLOW_UP_PAYMENT_HINT.test(message)) {
    scenarios.push(calculatePaymentScenario(profile, priorUserAmount, {
      label: 'referenced_prior_payment_from_saved_balance',
    }));
  }

  return scenarios;
};

module.exports = {
  formatINR,
  utilizationBand,
  calculateUtilization,
  buildProfileSnapshot,
  extractPaymentAmount,
  calculatePaymentScenario,
  extractPaymentScenarios,
};
