const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');

const { app } = require('../index');
const { createRateLimiter } = require('../middleware/rateLimit');
const { buildBudgetAnalysis, buildCreditProfileAnalysis } = require('../utils/creditProfileAnalysis');
const { simulateDebtRepayment } = require('../utils/debtSimulator');

const baseProfile = {
  monthlyIncome: 60000,
  totalCreditLimit: 50000,
  outstandingBalance: 35000,
  missedPaymentsLast12Months: 1,
  activeCreditAccounts: 3,
  recentCreditApplications: 2,
};

const requestRaw = (baseUrl, method, path, { rawBody, headers = {}, cookie } = {}) =>
  new Promise((resolve, reject) => {
    const url = new URL(path, baseUrl);
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(rawBody !== undefined ? { 'Content-Length': Buffer.byteLength(rawBody) } : {}),
          ...(cookie ? { Cookie: cookie } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          let json = null;
          try { json = raw ? JSON.parse(raw) : null; } catch { json = null; }
          const setCookie = res.headers['set-cookie']?.[0]?.split(';')[0] || '';
          resolve({ status: res.statusCode, headers: res.headers, raw, json, cookie: setCookie });
        });
      }
    );
    req.on('error', reject);
    if (rawBody !== undefined) req.write(rawBody);
    req.end();
  });

const requestJson = (baseUrl, method, path, { body, headers = {}, cookie } = {}) =>
  requestRaw(baseUrl, method, path, {
    rawBody: body !== undefined ? JSON.stringify(body) : undefined,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    cookie,
  });

const withServer = async (t) => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(() => server.close());
  return `http://127.0.0.1:${port}`;
};

const registerCookie = async (baseUrl, tag) => {
  const res = await requestJson(baseUrl, 'POST', '/api/auth/register', {
    body: {
      name: `Test ${tag}`,
      email: `stage-${tag}-${Date.now()}@example.com`,
      password: 'Password123!',
    },
  });
  assert.equal(res.status, 201);
  assert.ok(res.cookie);
  return res.cookie;
};

test('Stage 1: database-unavailable guard refuses writes and never silently falls back to memoryStore', async (t) => {
  const baseUrl = await withServer(t);
  const cookie = await registerCookie(baseUrl, 'dbguard');

  const convRes = await requestJson(baseUrl, 'POST', '/api/coach/conversations', { cookie, body: {} });
  assert.equal(convRes.status, 201);
  const convId = convRes.json.conversation._id;

  const savedRequire = process.env.REQUIRE_MONGO;
  const savedUri = process.env.MONGO_URI;
  const savedPreview = process.env.PREVIEW_MEMORY_MODE;
  t.after(() => {
    if (savedRequire === undefined) delete process.env.REQUIRE_MONGO;
    else process.env.REQUIRE_MONGO = savedRequire;
    if (savedUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = savedUri;
    if (savedPreview === undefined) delete process.env.PREVIEW_MEMORY_MODE;
    else process.env.PREVIEW_MEMORY_MODE = savedPreview;
  });

  // Case A: REQUIRE_MONGO=true while disconnected (outside explicit preview memory mode)
  delete process.env.PREVIEW_MEMORY_MODE;
  process.env.REQUIRE_MONGO = 'true';
  delete process.env.MONGO_URI;

  const healthA = await requestJson(baseUrl, 'GET', '/api/health');
  assert.equal(healthA.status, 503);
  assert.equal(healthA.json.database, 'unavailable');

  const regA = await requestJson(baseUrl, 'POST', '/api/auth/register', {
    body: { name: 'Blocked', email: `blocked-${Date.now()}@example.com`, password: 'Password123!' },
  });
  assert.equal(regA.status, 503);
  assert.equal(regA.json.code, 'DATABASE_UNAVAILABLE');

  const profA = await requestJson(baseUrl, 'GET', '/api/profile', { cookie });
  assert.equal(profA.status, 503);
  assert.equal(profA.json.code, 'DATABASE_UNAVAILABLE');

  const listA = await requestJson(baseUrl, 'GET', '/api/coach/conversations', { cookie });
  assert.equal(listA.status, 503);
  assert.equal(listA.json.code, 'DATABASE_UNAVAILABLE');

  const msgA = await requestJson(baseUrl, 'POST', `/api/coach/conversations/${convId}/messages`, {
    cookie,
    body: { message: 'Should not pretend this saved' },
  });
  assert.equal(msgA.status, 503);
  assert.equal(msgA.json.code, 'DATABASE_UNAVAILABLE');

  // Case B: MONGO_URI configured while disconnected
  delete process.env.REQUIRE_MONGO;
  process.env.MONGO_URI = 'mongodb://127.0.0.1:27017/creditwise_disconnected_test';

  const healthB = await requestJson(baseUrl, 'GET', '/api/health');
  assert.equal(healthB.status, 503);
  assert.equal(healthB.json.database, 'unavailable');

  const createB = await requestJson(baseUrl, 'POST', '/api/profile', { cookie, body: baseProfile });
  assert.equal(createB.status, 503);
  assert.equal(createB.json.code, 'DATABASE_UNAVAILABLE');
});

test('Stage 3: JWT hardening, headers, CSRF origin check, payload limits, injection, and rate limiting', async (t) => {
  const baseUrl = await withServer(t);
  const jwtSecret = process.env.JWT_SECRET || 'dev-insecure-change-me';

  // Security headers present; x-powered-by and x-frame-options absent
  const health = await requestJson(baseUrl, 'GET', '/api/health');
  assert.equal(health.headers['x-content-type-options'], 'nosniff');
  assert.equal(health.headers['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.equal(health.headers['x-powered-by'], undefined);
  assert.equal(health.headers['x-frame-options'], undefined);

  // Missing, malformed, wrong-secret, expired, and alg:none tokens -> 401
  const missingJwt = await requestJson(baseUrl, 'GET', '/api/profile');
  assert.equal(missingJwt.status, 401);

  const malformedJwt = await requestJson(baseUrl, 'GET', '/api/profile', {
    cookie: 'creditwise_token=not.a.jwt',
  });
  assert.equal(malformedJwt.status, 401);

  const wrongSecretJwt = jwt.sign({ id: 'abc' }, 'wrong-secret', { algorithm: 'HS256', expiresIn: '1h' });
  const wrongRes = await requestJson(baseUrl, 'GET', '/api/profile', {
    cookie: `creditwise_token=${wrongSecretJwt}`,
  });
  assert.equal(wrongRes.status, 401);

  const expiredJwt = jwt.sign({ id: 'abc' }, jwtSecret, { algorithm: 'HS256', expiresIn: '-10s' });
  const expiredRes = await requestJson(baseUrl, 'GET', '/api/profile', {
    cookie: `creditwise_token=${expiredJwt}`,
  });
  assert.equal(expiredRes.status, 401);

  const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const algNonePayload = Buffer.from(JSON.stringify({ id: 'admin' })).toString('base64url');
  const algNoneRes = await requestJson(baseUrl, 'GET', '/api/profile', {
    cookie: `creditwise_token=${algNoneHeader}.${algNonePayload}.`,
  });
  assert.equal(algNoneRes.status, 401);

  // Cross-origin mutating request -> 403
  const csrfRes = await requestJson(baseUrl, 'POST', '/api/auth/login', {
    headers: { Origin: 'https://evil.example' },
    body: { email: 'a@example.com', password: 'Password123!' },
  });
  assert.equal(csrfRes.status, 403);

  // NoSQL operator injection -> 400
  const nosqlRes = await requestJson(baseUrl, 'POST', '/api/auth/login', {
    body: { email: { $gt: '' }, password: 'Password123!' },
  });
  assert.equal(nosqlRes.status, 400);

  // Malformed JSON -> 400 without stack trace
  const badJsonRes = await requestRaw(baseUrl, 'POST', '/api/auth/login', {
    headers: { 'Content-Type': 'application/json' },
    rawBody: '{ invalid json',
  });
  assert.equal(badJsonRes.status, 400);
  assert.equal(badJsonRes.raw.includes('at '), false);

  // Oversized JSON payload (> 16kb) -> 413
  const bigBody = JSON.stringify({ email: 'a@example.com', password: 'x'.repeat(20 * 1024) });
  const tooLargeRes = await requestRaw(baseUrl, 'POST', '/api/auth/login', {
    headers: { 'Content-Type': 'application/json' },
    rawBody: bigBody,
  });
  assert.equal(tooLargeRes.status, 413);

  // Rate limiter middleware enforces 429 + Retry-After + X-RateLimit-* headers
  const limiter = createRateLimiter({ windowMs: 60000, max: 2, keyGenerator: () => 'unit-key' });
  const invokeLimiter = () => {
    const out = { status: 200, headers: {}, body: null, nextCalled: false };
    const res = {
      setHeader: (k, v) => { out.headers[k] = v; },
      status: (code) => {
        out.status = code;
        return { json: (payload) => { out.body = payload; return out; } };
      },
    };
    limiter({}, res, () => { out.nextCalled = true; });
    return out;
  };
  assert.equal(invokeLimiter().nextCalled, true);
  assert.equal(invokeLimiter().nextCalled, true);
  const blocked = invokeLimiter();
  assert.equal(blocked.nextCalled, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.code, 'RATE_LIMITED');
  assert.ok(Number(blocked.headers['Retry-After']) >= 1);
  assert.equal(blocked.headers['X-RateLimit-Remaining'], '0');

  // Script-tag content in coach message is treated as plain text (never executed/mutated)
  const cookie = await registerCookie(baseUrl, 'xss');
  await requestJson(baseUrl, 'POST', '/api/profile', { cookie, body: baseProfile });
  const convRes = await requestJson(baseUrl, 'POST', '/api/coach/conversations', { cookie, body: {} });
  const convId = convRes.json.conversation._id;
  app.locals.generateCoachReply = async ({ message }) => `Echo safe: ${message}`;
  t.after(() => { delete app.locals.generateCoachReply; });

  const xssPayload = '<script>alert(1)</script>';
  const msgRes = await requestJson(baseUrl, 'POST', `/api/coach/conversations/${convId}/messages`, {
    cookie,
    body: { message: xssPayload },
  });
  assert.equal(msgRes.status, 201);
  assert.equal(msgRes.json.userMessage.content, xssPayload);
  assert.match(msgRes.headers['content-type'], /application\/json/);

  // Proxied HTTPS preview origin (e.g. APP_URL) succeeds on login and sets iframe-compatible cookie
  const proxyEmail = `proxy-${Date.now()}@example.com`;
  const proxyReg = await requestJson(baseUrl, 'POST', '/api/auth/register', {
    headers: process.env.APP_URL ? { Origin: process.env.APP_URL.replace(/\/+$/, '') } : { Origin: 'https://localhost' },
    body: { name: 'Proxy User', email: proxyEmail, password: 'Password123!' },
  });
  if (process.env.APP_URL) {
    assert.equal(proxyReg.status, 201);
    const setCookieHeader = proxyReg.headers['set-cookie']?.[0] || '';
    assert.match(setCookieHeader, /HttpOnly/i);
    assert.match(setCookieHeader, /Secure/i);
    assert.match(setCookieHeader, /SameSite=None/i);
    assert.match(setCookieHeader, /Partitioned/i);
  }
});

test('Stage 4: budget analysis never defaults missing values to 0 and computes accurate ratios', () => {
  // Missing optional budget fields stay null
  const missing = buildBudgetAnalysis(baseProfile);
  assert.equal(missing.hasBudgetInputs, false);
  assert.equal(missing.monthlyExpenses, null);
  assert.equal(missing.monthlyEMIPayments, null);
  assert.equal(missing.monthlySavings, null);
  assert.equal(missing.monthlyDisposableIncome, null);
  assert.equal(missing.remainingMonthlyCashFlow, null);
  assert.equal(missing.expenseToIncomeRatioPct, null);
  assert.equal(missing.emiToIncomeRatioPct, null);
  assert.equal(missing.savingsRatePct, null);

  const missingAnalysis = buildCreditProfileAnalysis(baseProfile);
  assert.ok(missingAnalysis.structuredSuggestions.some((s) => s.id === 'insufficient-budget-data'));

  // Full budget inputs
  const fullProfile = {
    ...baseProfile,
    monthlyExpenses: 25000,
    monthlyEMIPayments: 25000,
    monthlySavings: 5000,
    financialGoal: 'Lower utilization below 30%',
  };
  const full = buildBudgetAnalysis(fullProfile);
  assert.equal(full.hasBudgetInputs, true);
  assert.equal(full.monthlyDisposableIncome, 10000);
  assert.equal(full.remainingMonthlyCashFlow, 5000);
  assert.equal(full.expenseToIncomeRatioPct, 41.67);
  assert.equal(full.emiToIncomeRatioPct, 41.67);
  assert.equal(full.savingsRatePct, 8.33);
  assert.equal(full.financialGoal, 'Lower utilization below 30%');

  const fullAnalysis = buildCreditProfileAnalysis(fullProfile);
  assert.ok(fullAnalysis.structuredSuggestions.some((s) => s.id === 'high-emi-burden' && s.priority === 'high'));
  assert.equal(fullAnalysis.structuredSuggestions[0].priority, 'high');

  // Negative disposable income
  const deficitAnalysis = buildCreditProfileAnalysis({
    ...baseProfile,
    monthlyExpenses: 40000,
    monthlyEMIPayments: 25000,
  });
  assert.equal(deficitAnalysis.budgetAnalysis.monthlyDisposableIncome, -5000);
  assert.ok(deficitAnalysis.structuredSuggestions.some((s) => s.id === 'negative-disposable-income' && s.priority === 'high'));
});

test('Stage 4: debt repayment simulator unit math and POST /api/profile/simulate-debt endpoint', async (t) => {
  // Zero-interest loan
  const zeroInterest = simulateDebtRepayment({
    outstandingDebt: 12000,
    annualInterestRatePct: 0,
    monthlyRepayment: 3000,
    extraMonthlyPayment: 1000,
  });
  assert.equal(zeroInterest.baseline.payable, true);
  assert.equal(zeroInterest.baseline.monthsToPayoff, 4);
  assert.equal(zeroInterest.baseline.totalInterestPaid, 0);
  assert.equal(zeroInterest.accelerated.monthsToPayoff, 3);
  assert.equal(zeroInterest.comparison.monthsSaved, 1);
  assert.equal(zeroInterest.comparison.interestSaved, 0);

  // Positive-interest amortization (₹35,000 at 18% APR, ₹3,000/mo, +₹1,000/mo extra)
  const sim = simulateDebtRepayment({
    outstandingDebt: 35000,
    annualInterestRatePct: 18,
    monthlyRepayment: 3000,
    extraMonthlyPayment: 1000,
  });
  assert.equal(sim.baseline.payable, true);
  assert.equal(sim.baseline.monthsToPayoff, 13);
  assert.equal(sim.accelerated.payable, true);
  assert.equal(sim.accelerated.monthsToPayoff, 10);
  assert.equal(sim.comparison.monthsSaved, 3);
  assert.ok(sim.comparison.interestSaved > 0);
  assert.match(sim.assumptions, /fixed annual interest rate/i);
  assert.ok(Array.isArray(sim.baseline.schedule));
  assert.ok(sim.baseline.schedule.length >= 2 && sim.baseline.schedule.length <= 25);
  assert.deepEqual({ month: sim.baseline.schedule[0].month, balance: sim.baseline.schedule[0].balance }, { month: 0, balance: 35000 });
  assert.equal(sim.baseline.schedule[sim.baseline.schedule.length - 1].balance, 0);
  assert.ok(Array.isArray(sim.accelerated.schedule));
  assert.equal(sim.accelerated.schedule[0].balance, 35000);
  assert.equal(sim.accelerated.schedule[sim.accelerated.schedule.length - 1].balance, 0);

  // Unpayable payment (<= first-month interest)
  const unpayable = simulateDebtRepayment({
    outstandingDebt: 35000,
    annualInterestRatePct: 24,
    monthlyRepayment: 500,
  });
  assert.equal(unpayable.baseline.payable, false);
  assert.equal(unpayable.baseline.firstMonthInterest, 700);
  assert.match(unpayable.baseline.reason, /first-month interest/i);
  assert.deepEqual(unpayable.baseline.schedule, []);

  // Endpoint tests (auth, validation, backward-compatible profile save)
  const baseUrl = await withServer(t);
  const unauth = await requestJson(baseUrl, 'POST', '/api/profile/simulate-debt', {
    body: { outstandingDebt: 35000, annualInterestRatePct: 18, monthlyRepayment: 3000 },
  });
  assert.equal(unauth.status, 401);

  const cookie = await registerCookie(baseUrl, 'stage4');
  // Original 6-field profile still works cleanly
  const savedOldShape = await requestJson(baseUrl, 'POST', '/api/profile', {
    cookie,
    body: baseProfile,
  });
  assert.equal(savedOldShape.status, 201);
  assert.equal(savedOldShape.json.analysis.budgetAnalysis.hasBudgetInputs, false);
  assert.equal(savedOldShape.json.analysis.budgetAnalysis.monthlyExpenses, null);

  // Missing interest rate rejected (never invented)
  const missingRate = await requestJson(baseUrl, 'POST', '/api/profile/simulate-debt', {
    cookie,
    body: { outstandingDebt: 35000, monthlyRepayment: 3000 },
  });
  assert.equal(missingRate.status, 400);

  // Negative interest rate rejected
  const negRate = await requestJson(baseUrl, 'POST', '/api/profile/simulate-debt', {
    cookie,
    body: { outstandingDebt: 35000, annualInterestRatePct: -5, monthlyRepayment: 3000 },
  });
  assert.equal(negRate.status, 400);

  // Valid request returns deterministic comparison + amortization schedule
  const okSim = await requestJson(baseUrl, 'POST', '/api/profile/simulate-debt', {
    cookie,
    body: { outstandingDebt: 35000, annualInterestRatePct: 18, monthlyRepayment: 3000, extraMonthlyPayment: 1000 },
  });
  assert.equal(okSim.status, 200);
  assert.equal(okSim.json.comparison.monthsSaved, 3);
  assert.ok(Array.isArray(okSim.json.baseline.schedule));
  assert.equal(okSim.json.baseline.schedule[0].month, 0);
  assert.equal(okSim.json.baseline.schedule[0].balance, 35000);
  assert.equal(okSim.json.baseline.schedule[okSim.json.baseline.schedule.length - 1].balance, 0);
  assert.ok(okSim.json.accelerated.schedule.length <= 25);
});
