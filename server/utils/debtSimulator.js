const MAX_MONTHS = 600; // 50-year safety cap to prevent runaway loops.
const round2 = (value) => Number(value.toFixed(2));

const runAmortization = ({ debt, annualRatePct, monthlyPayment }) => {
  const principal = round2(Number(debt));
  const ratePct = Number(annualRatePct);
  const payment = round2(Number(monthlyPayment));
  const monthlyRate = ratePct / 12 / 100;

  if (principal <= 0) {
    return {
      payable: true,
      monthsToPayoff: 0,
      totalInterestPaid: 0,
      totalRepayment: 0,
      firstMonthInterest: 0,
      exceedsMaxDuration: false,
      schedule: [],
    };
  }

  const firstMonthInterest = round2(principal * monthlyRate);
  if (payment <= firstMonthInterest) {
    return {
      payable: false,
      monthsToPayoff: null,
      totalInterestPaid: null,
      totalRepayment: null,
      firstMonthInterest,
      exceedsMaxDuration: false,
      schedule: [],
      reason: `Monthly payment must be greater than first-month interest (₹${firstMonthInterest.toLocaleString('en-IN')}) to reduce the debt.`,
    };
  }

  let balance = principal;
  let totalInterest = 0;
  let months = 0;
  const rawPoints = [{ month: 0, balance: principal, cumulativeInterest: 0 }];

  while (balance > 0.005 && months < MAX_MONTHS) {
    const interest = balance * monthlyRate;
    const neededToClear = balance + interest;
    const actualPayment = Math.min(payment, neededToClear);
    const principalPaid = actualPayment - interest;

    totalInterest += interest;
    balance = Math.max(0, balance - principalPaid);
    months += 1;
    rawPoints.push({
      month: months,
      balance: round2(balance),
      cumulativeInterest: round2(totalInterest),
    });
  }

  // Sample evenly (max 25 points) while always preserving the start and end points.
  const maxPoints = 25;
  const schedule = rawPoints.length <= maxPoints
    ? rawPoints
    : Array.from({ length: maxPoints }, (_, idx) => {
      const targetIndex = Math.round((idx * (rawPoints.length - 1)) / (maxPoints - 1));
      return rawPoints[targetIndex];
    });

  const exceedsMaxDuration = balance > 0.005;
  const totalInterestRounded = round2(totalInterest);

  return {
    payable: !exceedsMaxDuration,
    monthsToPayoff: exceedsMaxDuration ? null : months,
    totalInterestPaid: exceedsMaxDuration ? null : totalInterestRounded,
    totalRepayment: exceedsMaxDuration ? null : round2(principal + totalInterestRounded),
    firstMonthInterest,
    exceedsMaxDuration,
    schedule: exceedsMaxDuration ? [] : schedule,
    ...(exceedsMaxDuration
      ? { reason: 'At this payment amount, payoff exceeds 50 years. Try increasing the monthly repayment.' }
      : {}),
  };
};

const simulateDebtRepayment = ({
  outstandingDebt,
  annualInterestRatePct,
  monthlyRepayment,
  extraMonthlyPayment = 0,
}) => {
  const extra = round2(Math.max(0, Number(extraMonthlyPayment) || 0));
  const baseline = runAmortization({
    debt: outstandingDebt,
    annualRatePct: annualInterestRatePct,
    monthlyPayment: monthlyRepayment,
  });

  const hasExtra = extra > 0;
  const accelerated = hasExtra
    ? runAmortization({
      debt: outstandingDebt,
      annualRatePct: annualInterestRatePct,
      monthlyPayment: Number(monthlyRepayment) + extra,
    })
    : null;

  let comparison = null;
  if (hasExtra && baseline.payable && accelerated?.payable) {
    comparison = {
      extraMonthlyPayment: extra,
      monthsSaved: baseline.monthsToPayoff - accelerated.monthsToPayoff,
      interestSaved: round2(baseline.totalInterestPaid - accelerated.totalInterestPaid),
      totalRepaymentSaved: round2(baseline.totalRepayment - accelerated.totalRepayment),
    };
  }

  return {
    inputs: {
      outstandingDebt: round2(Number(outstandingDebt)),
      annualInterestRatePct: round2(Number(annualInterestRatePct)),
      monthlyRepayment: round2(Number(monthlyRepayment)),
      extraMonthlyPayment: extra,
    },
    baseline,
    accelerated,
    comparison,
    assumptions: 'Assumes a fixed annual interest rate compounded monthly, equal monthly payments on time, and no additional charges, fees, or new spending.',
  };
};

module.exports = { simulateDebtRepayment, runAmortization };
