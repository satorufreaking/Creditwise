const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { app } = require('../index');
const memoryStore = require('../utils/memoryStore');
const {
  accountInputSchema,
  accountsArraySchema,
  calculateAccountSummary,
  buildLegacyAccounts,
  needsLegacyMigration,
} = require('../utils/creditAccounts');
const { buildCreditProfileAnalysis } = require('../utils/creditProfileAnalysis');
const { buildProfileSnapshot, calculatePaymentScenario } = require('../utils/creditCoachMath');

const requestJson = (baseUrl, method, path, { body, cookie } = {}) =>
  new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = raw ? JSON.parse(raw) : null; } catch { json = null; }
          const setCookie = res.headers['set-cookie']?.[0]?.split(';')[0] || '';
          resolve({ status: res.statusCode, json, cookie: setCookie });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });

const registerAndGetCookie = async (baseUrl, name, email, password = 'Password123!') => {
  const res = await requestJson(baseUrl, 'POST', '/api/auth/register', {
    body: { name, email, password },
  });
  assert.equal(res.status, 201);
  assert.ok(res.cookie);
  return { cookie: res.cookie, userId: res.json.user.id || res.json.user._id };
};

test('Account summary math: separates credit cards from loans and excludes loans from utilization', () => {
  const summary = calculateAccountSummary([
    { name: 'HDFC Millennia', type: 'Credit Card', creditLimit: 100000, outstandingBalance: 40000, interestRatePct: 36 },
    { name: 'ICICI Amazon Pay', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 5000 },
    { name: 'SBI Personal Loan', type: 'Personal Loan', outstandingBalance: 250000, interestRatePct: 12.5 },
    { name: 'HDFC Home Loan', type: 'Home Loan', creditLimit: 5000000, outstandingBalance: 1800000, interestRatePct: 8.75 },
    { name: 'Other Credit Line', type: 'Other', outstandingBalance: 10000 },
  ]);

  assert.equal(summary.creditCardCount, 2);
  assert.equal(summary.loanCount, 3);
  assert.equal(summary.totalAccountCount, 5);

  // Individual credit card utilization
  assert.equal(summary.accounts[0].utilizationPct, 40);
  assert.equal(summary.accounts[0].availableCredit, 60000);
  assert.equal(summary.accounts[1].utilizationPct, 10);
  assert.equal(summary.accounts[1].availableCredit, 45000);

  // Loans/Other excluded from utilization
  assert.equal(summary.accounts[2].utilizationPct, null);
  assert.equal(summary.accounts[2].availableCredit, null);
  assert.equal(summary.accounts[3].utilizationPct, null);
  assert.equal(summary.accounts[4].utilizationPct, null);

  // Combined card utilization = (40,000 + 5,000) / (100,000 + 50,000) * 100 = 30%
  assert.equal(summary.totalCardBalance, 45000);
  assert.equal(summary.totalCardLimit, 150000);
  assert.equal(summary.combinedCardUtilization, 30);
  assert.equal(summary.availableRevolvingCredit, 105000);

  // Total debt across ALL accounts
  assert.equal(summary.totalLoanBalance, 2060000);
  assert.equal(summary.totalOutstandingDebt, 2105000);
  assert.equal(summary.balanceToReach30Pct, 45000);
  assert.equal(summary.paymentToReach30Pct, 0);
});

test('Account summary math: loans-only profile returns null card utilization and zero revolving credit', () => {
  const summary = calculateAccountSummary([
    { name: 'Axis Auto Loan', type: 'Auto Loan', outstandingBalance: 450000, interestRatePct: 9.2 },
    { name: 'Education Balance', type: 'Other', outstandingBalance: 150000 },
  ]);

  assert.equal(summary.creditCardCount, 0);
  assert.equal(summary.loanCount, 2);
  assert.equal(summary.totalCardBalance, 0);
  assert.equal(summary.totalCardLimit, 0);
  assert.equal(summary.combinedCardUtilization, null);
  assert.equal(summary.combinedCardUtilizationBand, 'unavailable');
  assert.equal(summary.availableRevolvingCredit, 0);
  assert.equal(summary.totalLoanBalance, 600000);
  assert.equal(summary.totalOutstandingDebt, 600000);

  const analysis = buildCreditProfileAnalysis({
    monthlyIncome: 80000,
    missedPaymentsLast12Months: 0,
    recentCreditApplications: 0,
    creditAccounts: [
      { name: 'Axis Auto Loan', type: 'Auto Loan', outstandingBalance: 450000, interestRatePct: 9.2 },
    ],
  });
  assert.equal(analysis.creditUtilization, null);
  assert.equal(analysis.accountSummary.totalOutstandingDebt, 450000);
});

test('Validation: rejects negative values, missing fields, invalid card limits, bad APRs, and duplicates', () => {
  // Missing name
  assert.equal(accountInputSchema.safeParse({
    name: '   ',
    type: 'Credit Card',
    creditLimit: 50000,
    outstandingBalance: 10000,
  }).success, false);

  // Credit card missing or zero limit
  assert.equal(accountInputSchema.safeParse({
    name: 'No Limit Card',
    type: 'Credit Card',
    outstandingBalance: 5000,
  }).success, false);
  assert.equal(accountInputSchema.safeParse({
    name: 'Zero Limit Card',
    type: 'Credit Card',
    creditLimit: 0,
    outstandingBalance: 0,
  }).success, false);

  // Card balance > limit
  assert.equal(accountInputSchema.safeParse({
    name: 'Over Limit Card',
    type: 'Credit Card',
    creditLimit: 50000,
    outstandingBalance: 60000,
  }).success, false);

  // Negative balance / limit
  assert.equal(accountInputSchema.safeParse({
    name: 'Neg Loan',
    type: 'Personal Loan',
    outstandingBalance: -500,
  }).success, false);
  assert.equal(accountInputSchema.safeParse({
    name: 'Neg Limit Card',
    type: 'Credit Card',
    creditLimit: -10000,
    outstandingBalance: 0,
  }).success, false);

  // Invalid APR
  assert.equal(accountInputSchema.safeParse({
    name: 'Neg APR Loan',
    type: 'Personal Loan',
    outstandingBalance: 10000,
    interestRatePct: -1,
  }).success, false);
  assert.equal(accountInputSchema.safeParse({
    name: 'High APR Loan',
    type: 'Personal Loan',
    outstandingBalance: 10000,
    interestRatePct: 120,
  }).success, false);

  // Invalid type / unexpected extra field (strict)
  assert.equal(accountInputSchema.safeParse({
    name: 'Bad Type',
    type: 'Crypto Wallet',
    outstandingBalance: 1000,
  }).success, false);
  assert.equal(accountInputSchema.safeParse({
    name: 'Spoofed',
    type: 'Personal Loan',
    outstandingBalance: 1000,
    cibilScore: 800,
  }).success, false);

  // Loan without credit limit succeeds
  assert.equal(accountInputSchema.safeParse({
    name: 'HDFC Personal Loan',
    type: 'Personal Loan',
    outstandingBalance: 120000,
    interestRatePct: 11.5,
  }).success, true);

  // Duplicate (name, type) rejected case-insensitively
  assert.equal(accountsArraySchema.safeParse([
    { name: 'HDFC Millennia', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 10000 },
    { name: '  hdfc millennia ', type: 'Credit Card', creditLimit: 30000, outstandingBalance: 5000 },
  ]).success, false);

  // Same name with DIFFERENT account type is allowed
  assert.equal(accountsArraySchema.safeParse([
    { name: 'HDFC Bank', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 10000 },
    { name: 'HDFC Bank', type: 'Personal Loan', outstandingBalance: 150000 },
  ]).success, true);
});

test('Backward compatibility: legacy profile builds card account and migrates cleanly', () => {
  const legacyProfile = {
    monthlyIncome: 60000,
    totalCreditLimit: 50000,
    outstandingBalance: 35000,
    missedPaymentsLast12Months: 0,
    activeCreditAccounts: 2,
    recentCreditApplications: 0,
  };

  assert.equal(needsLegacyMigration(legacyProfile), true);
  const migrated = buildLegacyAccounts(legacyProfile);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].type, 'Credit Card');
  assert.equal(migrated[0].creditLimit, 50000);
  assert.equal(migrated[0].outstandingBalance, 35000);

  const zeroLimitLegacy = { totalCreditLimit: 0, outstandingBalance: 12000 };
  const migratedOther = buildLegacyAccounts(zeroLimitLegacy);
  assert.equal(migratedOther.length, 1);
  assert.equal(migratedOther[0].type, 'Other');
  assert.equal(migratedOther[0].outstandingBalance, 12000);
});

test('Profile multi-account API CRUD, isolation, legacy migration, and Coach grounding', async (t) => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const capturedCoachCalls = [];
  app.locals.generateCoachReply = async (args) => {
    capturedCoachCalls.push(args);
    return 'Grounded multi-account reply';
  };

  t.after(() => {
    delete app.locals.generateCoachReply;
    server.close();
  });

  // Unauthenticated access blocked
  const unauthAdd = await requestJson(baseUrl, 'POST', '/api/profile/accounts', {
    body: { name: 'Card', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 10000 },
  });
  assert.equal(unauthAdd.status, 401);

  const userA = await registerAndGetCookie(baseUrl, 'Multi A', `multia-${Date.now()}@example.com`);
  const userB = await registerAndGetCookie(baseUrl, 'Multi B', `multib-${Date.now()}@example.com`);

  // Create multi-account profile for User A (2 cards + 1 loan)
  const createRes = await requestJson(baseUrl, 'POST', '/api/profile', {
    cookie: userA.cookie,
    body: {
      monthlyIncome: 100000,
      missedPaymentsLast12Months: 0,
      recentCreditApplications: 1,
      accounts: [
        { name: 'HDFC Regalia', type: 'Credit Card', creditLimit: 100000, outstandingBalance: 80000, interestRatePct: 36 },
        { name: 'ICICI Coral', type: 'Credit Card', creditLimit: 100000, outstandingBalance: 0, interestRatePct: 34 },
        { name: 'SBI Personal Loan', type: 'Personal Loan', outstandingBalance: 300000, interestRatePct: 12 },
      ],
    },
  });
  assert.equal(createRes.status, 201);
  const summaryA = createRes.json.analysis.accountSummary;
  assert.equal(summaryA.creditCardCount, 2);
  assert.equal(summaryA.loanCount, 1);
  assert.equal(summaryA.combinedCardUtilization, 40); // 80k / 200k = 40%, loan excluded
  assert.equal(summaryA.availableRevolvingCredit, 120000);
  assert.equal(summaryA.totalLoanBalance, 300000);
  assert.equal(summaryA.totalOutstandingDebt, 380000);
  assert.equal(createRes.json.profile.totalCreditLimit, 200000);
  assert.equal(createRes.json.profile.outstandingBalance, 80000);

  // High individual card utilization (>=75%) flagged in structuredSuggestions even though combined is 40%
  assert.ok(
    createRes.json.analysis.structuredSuggestions.some(
      (s) => s.title === 'High usage on HDFC Regalia' && s.priority === 'high'
    )
  );
  // Highest-APR recommendation surfaces HDFC Regalia (36% APR)
  assert.ok(
    createRes.json.analysis.structuredSuggestions.some(
      (s) => s.id === 'highest-apr-focus' && s.title.includes('HDFC Regalia')
    )
  );

  // Add a 4th account via POST /api/profile/accounts
  const addRes = await requestJson(baseUrl, 'POST', '/api/profile/accounts', {
    cookie: userA.cookie,
    body: { name: 'Axis Flipkart', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 20000 },
  });
  assert.equal(addRes.status, 201);
  assert.equal(addRes.json.analysis.accountSummary.totalAccountCount, 4);
  assert.equal(addRes.json.analysis.accountSummary.totalCardLimit, 250000);
  assert.equal(addRes.json.analysis.accountSummary.totalCardBalance, 100000);
  assert.equal(addRes.json.analysis.accountSummary.combinedCardUtilization, 40);
  const addedId = addRes.json.analysis.accountSummary.accounts.find((a) => a.name === 'Axis Flipkart')._id;
  assert.ok(addedId);

  // Reject duplicate account
  const dupRes = await requestJson(baseUrl, 'POST', '/api/profile/accounts', {
    cookie: userA.cookie,
    body: { name: '  axis flipkart ', type: 'Credit Card', creditLimit: 40000, outstandingBalance: 1000 },
  });
  assert.equal(dupRes.status, 400);

  // Edit account via PUT /api/profile/accounts/:id
  const editRes = await requestJson(baseUrl, 'PUT', `/api/profile/accounts/${addedId}`, {
    cookie: userA.cookie,
    body: { name: 'Axis Flipkart', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 5000, interestRatePct: 30 },
  });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.json.analysis.accountSummary.totalCardBalance, 85000);
  assert.equal(editRes.json.analysis.accountSummary.combinedCardUtilization, 34);
  assert.equal(editRes.json.analysis.accountSummary.totalOutstandingDebt, 385000);

  // Cross-user isolation: User B cannot edit or delete User A's account
  await requestJson(baseUrl, 'POST', '/api/profile', {
    cookie: userB.cookie,
    body: {
      monthlyIncome: 50000,
      missedPaymentsLast12Months: 0,
      recentCreditApplications: 0,
      accounts: [{ name: 'User B Card', type: 'Credit Card', creditLimit: 25000, outstandingBalance: 5000 }],
    },
  });
  const bEdit = await requestJson(baseUrl, 'PUT', `/api/profile/accounts/${addedId}`, {
    cookie: userB.cookie,
    body: { name: 'Hijack', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 0 },
  });
  assert.equal(bEdit.status, 404);
  const bDel = await requestJson(baseUrl, 'DELETE', `/api/profile/accounts/${addedId}`, {
    cookie: userB.cookie,
  });
  assert.equal(bDel.status, 404);

  // Malformed ID -> 404
  const badDel = await requestJson(baseUrl, 'DELETE', '/api/profile/accounts/not-an-id', {
    cookie: userA.cookie,
  });
  assert.equal(badDel.status, 404);

  // Coach context grounding uses multi-account breakdown and excludes loan from card utilization
  const coachRes = await requestJson(baseUrl, 'POST', '/api/coach/message', {
    cookie: userA.cookie,
    body: { message: 'What happens if I pay ₹10,000 toward my credit cards?' },
  });
  assert.equal(coachRes.status, 200);
  assert.equal(coachRes.json.calculations.creditUtilization, 34);
  assert.equal(coachRes.json.calculations.totalLoanBalance, 300000);
  assert.equal(coachRes.json.calculations.totalOutstandingDebt, 385000);
  assert.equal(coachRes.json.calculations.availableRevolvingCredit, 165000);
  assert.equal(coachRes.json.calculations.paymentScenarios[0].newBalance, 75000);
  assert.equal(coachRes.json.calculations.paymentScenarios[0].newUtilization, 30);

  const lastCoachCall = capturedCoachCalls[capturedCoachCalls.length - 1];
  assert.match(lastCoachCall.systemInstruction, /HDFC Regalia/);
  assert.match(lastCoachCall.systemInstruction, /SBI Personal Loan/);
  assert.match(lastCoachCall.systemInstruction, /36%/);
  assert.match(lastCoachCall.systemInstruction, /₹3,85,000/);

  // Delete account via DELETE /api/profile/accounts/:id
  const delRes = await requestJson(baseUrl, 'DELETE', `/api/profile/accounts/${addedId}`, {
    cookie: userA.cookie,
  });
  assert.equal(delRes.status, 200);
  assert.equal(delRes.json.analysis.accountSummary.totalAccountCount, 3);
  assert.equal(delRes.json.analysis.accountSummary.combinedCardUtilization, 40);

  // Legacy one-time migration via GET /api/profile on a raw document lacking creditAccounts
  const legacyUser = await registerAndGetCookie(baseUrl, 'Legacy User', `legacy-${Date.now()}@example.com`);
  await memoryStore.createProfile({
    user: legacyUser.userId,
    monthlyIncome: 60000,
    totalCreditLimit: 50000,
    outstandingBalance: 35000,
    missedPaymentsLast12Months: 0,
    activeCreditAccounts: 2,
    recentCreditApplications: 0,
  });

  const getMigrated = await requestJson(baseUrl, 'GET', '/api/profile', { cookie: legacyUser.cookie });
  assert.equal(getMigrated.status, 200);
  assert.equal(getMigrated.json.profile.migratedFromLegacy, true);
  assert.equal(getMigrated.json.analysis.accountSummary.totalAccountCount, 1);
  assert.equal(getMigrated.json.analysis.accountSummary.combinedCardUtilization, 70);
  assert.equal(getMigrated.json.analysis.accountSummary.totalOutstandingDebt, 35000);

  // Direct snapshot & payment scenario helper check with multi-account profile
  const snapshot = buildProfileSnapshot(getMigrated.json.profile, getMigrated.json.analysis);
  assert.equal(snapshot.creditUtilization, 70);
  assert.equal(snapshot.totalOutstandingDebt, 35000);
  const scenario = calculatePaymentScenario(getMigrated.json.profile, 20000);
  assert.equal(scenario.newBalance, 15000);
  assert.equal(scenario.newUtilization, 30);
});

test('Whole-rupee validation: rejects decimal money inputs, allows decimal APR, and preserves legacy decimals without rounding', async (t) => {
  // Schema-level checks
  assert.equal(accountInputSchema.safeParse({
    name: 'Decimal Limit Card',
    type: 'Credit Card',
    creditLimit: 50000.5,
    outstandingBalance: 10000,
  }).success, false);
  assert.equal(accountInputSchema.safeParse({
    name: 'Decimal Balance Card',
    type: 'Credit Card',
    creditLimit: 50000,
    outstandingBalance: 10000.75,
  }).success, false);
  assert.equal(accountInputSchema.safeParse({
    name: 'Decimal Balance Loan',
    type: 'Personal Loan',
    outstandingBalance: 125000.25,
  }).success, false);
  assert.equal(accountInputSchema.safeParse({
    name: 'Decimal APR Card',
    type: 'Credit Card',
    creditLimit: 50000,
    outstandingBalance: 10000,
    interestRatePct: 36.75,
  }).success, true);
  assert.equal(accountInputSchema.safeParse({
    name: 'Decimal APR Loan',
    type: 'Home Loan',
    outstandingBalance: 1500000,
    interestRatePct: 8.65,
  }).success, true);

  // Legacy migration helper must preserve fractional values verbatim
  const legacyFractional = {
    totalCreditLimit: 50000.5,
    outstandingBalance: 12345.75,
  };
  const migratedAccounts = buildLegacyAccounts(legacyFractional);
  assert.equal(migratedAccounts.length, 1);
  assert.equal(migratedAccounts[0].creditLimit, 50000.5);
  assert.equal(migratedAccounts[0].outstandingBalance, 12345.75);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(() => server.close());

  const user = await registerAndGetCookie(baseUrl, 'Rupee Int', `rupee-${Date.now()}@example.com`);

  // POST /api/profile rejects decimal monetary fields
  const invalidProfileCases = [
    { monthlyIncome: 60000.5 },
    { monthlyExpenses: 25000.25 },
    { monthlyEMIPayments: 10000.1 },
    { monthlySavings: 5000.99 },
    { accounts: [{ name: 'Card', type: 'Credit Card', creditLimit: 50000.5, outstandingBalance: 1000 }] },
    { accounts: [{ name: 'Card', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 1000.25 }] },
  ];
  for (const patch of invalidProfileCases) {
    const res = await requestJson(baseUrl, 'POST', '/api/profile', {
      cookie: user.cookie,
      body: {
        monthlyIncome: 60000,
        missedPaymentsLast12Months: 0,
        recentCreditApplications: 0,
        accounts: [{ name: 'Valid Card', type: 'Credit Card', creditLimit: 50000, outstandingBalance: 10000 }],
        ...patch,
      },
    });
    assert.equal(res.status, 400, `Expected 400 for patch ${JSON.stringify(patch)}, got ${res.status}`);
  }

  // Legacy POST /api/profile fields also reject decimals
  const legacyDecLimit = await requestJson(baseUrl, 'POST', '/api/profile', {
    cookie: user.cookie,
    body: {
      monthlyIncome: 60000,
      totalCreditLimit: 50000.5,
      outstandingBalance: 10000,
      missedPaymentsLast12Months: 0,
      activeCreditAccounts: 1,
      recentCreditApplications: 0,
    },
  });
  assert.equal(legacyDecLimit.status, 400);

  const legacyDecBal = await requestJson(baseUrl, 'POST', '/api/profile', {
    cookie: user.cookie,
    body: {
      monthlyIncome: 60000,
      totalCreditLimit: 50000,
      outstandingBalance: 10000.75,
      missedPaymentsLast12Months: 0,
      activeCreditAccounts: 1,
      recentCreditApplications: 0,
    },
  });
  assert.equal(legacyDecBal.status, 400);

  // Valid whole-rupee profile with decimal APR succeeds
  const validSave = await requestJson(baseUrl, 'POST', '/api/profile', {
    cookie: user.cookie,
    body: {
      monthlyIncome: 85000,
      monthlyExpenses: 32000,
      monthlyEMIPayments: 12000,
      monthlySavings: 15000,
      missedPaymentsLast12Months: 0,
      recentCreditApplications: 0,
      accounts: [
        { name: 'HDFC Card', type: 'Credit Card', creditLimit: 100000, outstandingBalance: 25000, interestRatePct: 36.75 },
      ],
    },
  });
  assert.equal(validSave.status, 201);
  assert.equal(validSave.json.profile.creditAccounts[0].interestRatePct, 36.75);
  const cardId = validSave.json.analysis.accountSummary.accounts[0]._id;

  // POST & PUT /api/profile/accounts reject decimal money and accept decimal APR
  const badAddLimit = await requestJson(baseUrl, 'POST', '/api/profile/accounts', {
    cookie: user.cookie,
    body: { name: 'Bad Card', type: 'Credit Card', creditLimit: 40000.5, outstandingBalance: 5000 },
  });
  assert.equal(badAddLimit.status, 400);

  const badAddBal = await requestJson(baseUrl, 'POST', '/api/profile/accounts', {
    cookie: user.cookie,
    body: { name: 'Bad Loan', type: 'Personal Loan', outstandingBalance: 10000.25 },
  });
  assert.equal(badAddBal.status, 400);

  const badEditBal = await requestJson(baseUrl, 'PUT', `/api/profile/accounts/${cardId}`, {
    cookie: user.cookie,
    body: { name: 'HDFC Card', type: 'Credit Card', creditLimit: 100000, outstandingBalance: 25000.5, interestRatePct: 36.75 },
  });
  assert.equal(badEditBal.status, 400);

  const goodEditApr = await requestJson(baseUrl, 'PUT', `/api/profile/accounts/${cardId}`, {
    cookie: user.cookie,
    body: { name: 'HDFC Card', type: 'Credit Card', creditLimit: 100000, outstandingBalance: 24000, interestRatePct: 38.25 },
  });
  assert.equal(goodEditApr.status, 200);
  assert.equal(goodEditApr.json.profile.creditAccounts[0].interestRatePct, 38.25);

  // POST /api/profile/simulate-debt rejects decimal money and accepts decimal APR
  const invalidSimCases = [
    { outstandingDebt: 50000.5, annualInterestRatePct: 18, monthlyRepayment: 5000, extraMonthlyPayment: 0 },
    { outstandingDebt: 50000, annualInterestRatePct: 18, monthlyRepayment: 5000.25, extraMonthlyPayment: 0 },
    { outstandingDebt: 50000, annualInterestRatePct: 18, monthlyRepayment: 5000, extraMonthlyPayment: 1000.75 },
  ];
  for (const body of invalidSimCases) {
    const simRes = await requestJson(baseUrl, 'POST', '/api/profile/simulate-debt', {
      cookie: user.cookie,
      body,
    });
    assert.equal(simRes.status, 400);
  }

  const validSim = await requestJson(baseUrl, 'POST', '/api/profile/simulate-debt', {
    cookie: user.cookie,
    body: {
      outstandingDebt: 50000,
      annualInterestRatePct: 18.75,
      monthlyRepayment: 5000,
      extraMonthlyPayment: 1500,
    },
  });
  assert.equal(validSim.status, 200);

  // Legacy fractional stored profile is NOT silently rounded on GET /api/profile migration
  const fracUser = await registerAndGetCookie(baseUrl, 'Legacy Frac', `legacyfrac-${Date.now()}@example.com`);
  await memoryStore.createProfile({
    user: fracUser.userId,
    monthlyIncome: 60000,
    totalCreditLimit: 50000.5,
    outstandingBalance: 12345.75,
    missedPaymentsLast12Months: 0,
    activeCreditAccounts: 1,
    recentCreditApplications: 0,
  });

  const fracGet = await requestJson(baseUrl, 'GET', '/api/profile', { cookie: fracUser.cookie });
  assert.equal(fracGet.status, 200);
  assert.equal(fracGet.json.profile.migratedFromLegacy, true);
  assert.equal(fracGet.json.profile.creditAccounts[0].creditLimit, 50000.5);
  assert.equal(fracGet.json.profile.creditAccounts[0].outstandingBalance, 12345.75);
  assert.ok(fracGet.json.analysis.accountSummary.combinedCardUtilization > 24);
  assert.ok(fracGet.json.analysis.accountSummary.combinedCardUtilization < 25);
});

