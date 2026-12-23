import { NavLink } from 'react-router-dom'
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  CircleDollarSign,
  Landmark,
  Lightbulb,
  PiggyBank,
  ShieldCheck,
  Target,
  WalletCards,
} from 'lucide-react'

import { formatINR } from '../utils/currency'

const inr = { format: formatINR }
const icons = { high: AlertCircle, medium: AlertCircle, low: CheckCircle2 }
const levelLabel = { high: 'High priority', medium: 'Medium priority', low: 'Healthy' }
const priorityLabel = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' }

const formatOptionalINR = (value) => (typeof value === 'number' && Number.isFinite(value) ? inr.format(value) : 'Not added')

function UtilizationRing({ percent, tone }) {
  const clamped = percent === null ? 0 : Math.min(100, Math.max(0, percent))
  const size = 148
  const stroke = 12
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference - (clamped / 100) * circumference

  // Position the 30% healthy reference tick around the circle (starting from top, -90deg)
  const angleRad = ((30 / 100) * 360 - 90) * (Math.PI / 180)
  const cx = size / 2
  const cy = size / 2
  const tx1 = cx + (radius - 9) * Math.cos(angleRad)
  const ty1 = cy + (radius - 9) * Math.sin(angleRad)
  const tx2 = cx + (radius + 9) * Math.cos(angleRad)
  const ty2 = cy + (radius + 9) * Math.sin(angleRad)

  return (
    <div className="util-ring-wrap">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="util-ring"
        role="img"
        aria-label={percent === null ? 'Credit utilization unavailable' : `Credit utilization ${percent}%`}
      >
        <circle cx={cx} cy={cy} r={radius} fill="none" stroke="var(--bg-subtle)" strokeWidth={stroke} />
        {percent !== null && (
          <circle
            cx={cx}
            cy={cy}
            r={radius}
            fill="none"
            className={`util-ring-arc ${tone || 'ok'}`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        )}
        <line x1={tx1} y1={ty1} x2={tx2} y2={ty2} stroke="var(--ink-primary)" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
      </svg>
      <div className="util-ring-center">
        <strong>{percent === null ? '—' : `${percent}%`}</strong>
        <span>{percent === null ? 'No limit' : 'used'}</span>
      </div>
    </div>
  )
}

function Metric({ icon: Icon, label, value, detail, tone = '' }) {
  return (
    <article className={`metric-card compact ${tone}`}>
      <div className="metric-head">
        <p>{label}</p>
        <div className="metric-icon"><Icon aria-hidden="true" /></div>
      </div>
      <strong>{value}</strong>
      <span className="metric-detail">{detail}</span>
    </article>
  )
}

function BudgetRatioRow({ label, pct, rawAmount, emptyHint, tone = '', cap = 100 }) {
  const hasValue = typeof pct === 'number' && Number.isFinite(pct)
  const width = hasValue ? Math.min(100, Math.max(0, (pct / cap) * 100)) : 0
  return (
    <div className="ratio-row">
      <div className="ratio-row-head">
        <span className="ratio-label">{label}</span>
        <span className="ratio-value">
          {hasValue ? (
            <>
              <strong>{pct}%</strong>
              <span className="meta-sep" aria-hidden="true">·</span>
              <small>{rawAmount}</small>
            </>
          ) : (
            <small className="ratio-missing">{emptyHint}</small>
          )}
        </span>
      </div>
      <div className="ratio-track" aria-hidden="true">
        <span className={`ratio-fill ${hasValue ? (tone || 'neutral') : 'empty'}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  )
}

export default function ProfileDashboard({ data }) {
  const { profile, analysis } = data
  const summary = analysis.accountSummary || {
    accounts: [],
    creditCardCount: profile.totalCreditLimit > 0 ? 1 : 0,
    loanCount: 0,
    totalAccountCount: profile.activeCreditAccounts || 0,
    totalCardBalance: profile.outstandingBalance || 0,
    totalCardLimit: profile.totalCreditLimit || 0,
    combinedCardUtilization: analysis.creditUtilization,
    availableRevolvingCredit: Math.max(0, (profile.totalCreditLimit || 0) - (profile.outstandingBalance || 0)),
    totalLoanBalance: 0,
    totalOutstandingDebt: profile.outstandingBalance || 0,
    balanceToReach30Pct: profile.totalCreditLimit > 0 ? Math.round(profile.totalCreditLimit * 0.3) : null,
    paymentToReach30Pct: profile.totalCreditLimit > 0 ? Math.max(0, (profile.outstandingBalance || 0) - Math.round(profile.totalCreditLimit * 0.3)) : null,
  }

  const utilValue = summary.combinedCardUtilization
  const utilization = utilValue === null ? 'N/A' : `${utilValue}%`
  const utilTone = utilValue === null ? '' : utilValue >= 75 ? 'high' : utilValue >= 30 ? 'medium' : 'ok'
  const availableCredit = summary.availableRevolvingCredit
  const target30Balance = summary.balanceToReach30Pct
  const payToReach30 = summary.paymentToReach30Pct
  const budget = analysis.budgetAnalysis || null
  const structuredSuggestions = Array.isArray(analysis.structuredSuggestions) ? analysis.structuredSuggestions : []

  const debtDetail = summary.loanCount > 0 && summary.creditCardCount > 0
    ? `${inr.format(summary.totalCardBalance)} cards · ${inr.format(summary.totalLoanBalance)} loans`
    : summary.loanCount > 0
      ? `${summary.loanCount} loan/other account${summary.loanCount === 1 ? '' : 's'}`
      : `Across ${summary.creditCardCount || 0} credit card${summary.creditCardCount === 1 ? '' : 's'}`

  const hasAnyBudgetMetric = budget && (
    budget.monthlyExpenses !== null ||
    budget.monthlyEMIPayments !== null ||
    budget.monthlySavings !== null
  )

  return (
    <div className="dashboard-stack">
      <section className="metric-grid four-col" aria-label="Credit profile summary">
        <Metric
          icon={WalletCards}
          label="Card utilization"
          value={utilization}
          detail={summary.creditCardCount > 0 ? 'Credit cards only · target < 30%' : 'Loans excluded from utilization'}
          tone={utilTone}
        />
        <Metric
          icon={Landmark}
          label="Total debt"
          value={inr.format(summary.totalOutstandingDebt)}
          detail={debtDetail}
        />
        <Metric
          icon={ShieldCheck}
          label="Available revolving"
          value={inr.format(availableCredit)}
          detail={summary.totalCardLimit > 0 ? `of ${inr.format(summary.totalCardLimit)} card limit` : 'Add a credit card limit'}
          tone={summary.totalCardLimit > 0 && availableCredit > 0 ? 'ok' : ''}
        />
        <Metric
          icon={CircleDollarSign}
          label="Monthly income"
          value={inr.format(profile.monthlyIncome)}
          detail="Reported take-home income"
        />
      </section>

      <section className="visual-grid" aria-label="Utilization and budget overview">
        <article className="panel util-panel" aria-labelledby="util-panel-title">
          <div className="panel-heading compact">
            <div>
              <p className="eyebrow">Credit cards only</p>
              <h2 id="util-panel-title">Revolving utilization</h2>
            </div>
            <NavLink className="inline-action" to="/simulator">
              Simulate <ArrowUpRight aria-hidden="true" />
            </NavLink>
          </div>

          <div className="util-panel-body">
            <UtilizationRing percent={utilValue} tone={utilTone} />
            <div className="util-facts">
              <div>
                <span>Card balances</span>
                <strong>{inr.format(summary.totalCardBalance)}</strong>
              </div>
              <div>
                <span>Total card limit</span>
                <strong>{inr.format(summary.totalCardLimit)}</strong>
              </div>
              <div>
                <span>30% target balance</span>
                <strong>{target30Balance !== null ? inr.format(target30Balance) : 'Unavailable'}</strong>
              </div>
              {payToReach30 !== null && payToReach30 > 0 ? (
                <p className="util-callout medium">
                  Paying down <strong>{inr.format(payToReach30)}</strong> on cards moves utilization to 30%.
                </p>
              ) : utilValue !== null ? (
                <p className="util-callout ok">
                  Combined credit card usage is at or below the 30% benchmark.
                </p>
              ) : (
                <p className="util-callout">
                  {summary.loanCount > 0
                    ? 'Loans are excluded from utilization. Add a credit card to track revolving usage.'
                    : 'Add a credit card with a limit in Profile to measure utilization.'}
                </p>
              )}
            </div>
          </div>
        </article>

        <article className="panel budget-panel" aria-labelledby="budget-title">
          <div className="panel-heading compact">
            <div>
              <p className="eyebrow">Cash flow</p>
              <h2 id="budget-title">Budget indicators</h2>
            </div>
            <div className="panel-icon emerald"><PiggyBank aria-hidden="true" /></div>
          </div>

          {budget?.financialGoal && (
            <p className="goal-banner">
              <Target aria-hidden="true" />
              <span><strong>Goal:</strong> {budget.financialGoal}</span>
            </p>
          )}

          {!budget || !hasAnyBudgetMetric ? (
            <div className="inline-empty">
              <p>Optional budget data hasn’t been added yet. Add monthly expenses, EMIs, or savings to unlock disposable income and ratio indicators.</p>
              <NavLink className="secondary-button" to="/profile">Add budget details</NavLink>
            </div>
          ) : (
            <>
              <div className="budget-summary-pair">
                <div className={`budget-kpi${budget.monthlyDisposableIncome !== null && budget.monthlyDisposableIncome < 0 ? ' negative' : ''}`}>
                  <span>Disposable income</span>
                  <strong>{formatOptionalINR(budget.monthlyDisposableIncome)}</strong>
                  <small>{budget.hasBudgetInputs ? 'Income − expenses − EMIs' : 'Needs expenses & EMIs'}</small>
                </div>
                <div className="budget-kpi">
                  <span>Remaining cash flow</span>
                  <strong>{formatOptionalINR(budget.remainingMonthlyCashFlow)}</strong>
                  <small>{budget.monthlySavings !== null ? 'After reported savings' : 'Before optional savings'}</small>
                </div>
              </div>

              <div className="ratio-list">
                <BudgetRatioRow
                  label="Expense-to-income"
                  pct={budget.expenseToIncomeRatioPct}
                  rawAmount={budget.monthlyExpenses !== null ? inr.format(budget.monthlyExpenses) : ''}
                  emptyHint="Expenses not added"
                  tone={budget.expenseToIncomeRatioPct !== null && budget.expenseToIncomeRatioPct >= 60 ? 'medium' : 'cobalt'}
                />
                <BudgetRatioRow
                  label="EMI-to-income"
                  pct={budget.emiToIncomeRatioPct}
                  rawAmount={budget.monthlyEMIPayments !== null ? inr.format(budget.monthlyEMIPayments) : ''}
                  emptyHint="EMIs not added"
                  tone={budget.emiToIncomeRatioPct !== null && budget.emiToIncomeRatioPct >= 40 ? 'high' : budget.emiToIncomeRatioPct >= 30 ? 'medium' : 'cobalt'}
                />
                <BudgetRatioRow
                  label="Savings rate"
                  pct={budget.savingsRatePct}
                  rawAmount={budget.monthlySavings !== null ? inr.format(budget.monthlySavings) : ''}
                  emptyHint="Savings not added"
                  tone="ok"
                />
              </div>
            </>
          )}
        </article>
      </section>

      <section className="panel accounts-overview-panel" aria-labelledby="accounts-overview-title">
        <div className="panel-heading compact">
          <div>
            <p className="eyebrow">Individual accounts</p>
            <h2 id="accounts-overview-title">Accounts breakdown</h2>
          </div>
          <NavLink className="inline-action" to="/profile">
            Manage accounts <ArrowUpRight aria-hidden="true" />
          </NavLink>
        </div>

        {summary.accounts.length === 0 ? (
          <div className="inline-empty">
            <p>No accounts recorded yet. Add your credit cards and loans in Profile to see individual balances and utilization.</p>
            <NavLink className="secondary-button" to="/profile">Add credit accounts</NavLink>
          </div>
        ) : (
          <div className="dash-account-list">
            {summary.accounts.map((acct, index) => {
              const tone = acct.utilizationPct === null ? '' : acct.utilizationPct >= 75 ? 'high' : acct.utilizationPct >= 30 ? 'medium' : 'ok'
              return (
                <div className="dash-account-row" key={acct._id || `${acct.name}-${acct.type}-${index}`}>
                  <div className="dash-account-meta">
                    <div className="dash-account-name">
                      <strong>{acct.name}</strong>
                      <span className="meta-sep" aria-hidden="true">·</span>
                      <span>{acct.type}</span>
                      {acct.interestRatePct !== null && (
                        <>
                          <span className="meta-sep" aria-hidden="true">·</span>
                          <span className="account-apr">{acct.interestRatePct}% APR</span>
                        </>
                      )}
                    </div>
                    {acct.isCreditCard && acct.utilizationPct !== null ? (
                      <div className="account-util-inline">
                        <div className="ratio-track" aria-hidden="true">
                          <span className={`ratio-fill ${tone}`} style={{ width: `${Math.min(100, Math.max(0, acct.utilizationPct))}%` }} />
                        </div>
                        <span className={`signal-text ${tone === 'ok' ? 'low' : tone}`}>{acct.utilizationPct}% used</span>
                      </div>
                    ) : (
                      <small className="account-loan-note">Excluded from credit card utilization</small>
                    )}
                  </div>
                  <div className="dash-account-balance">
                    <strong>{inr.format(acct.outstandingBalance)}</strong>
                    <small>
                      {acct.isCreditCard && acct.creditLimit !== null
                        ? `of ${inr.format(acct.creditLimit)} limit`
                        : 'Loan balance'}
                    </small>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="insight-grid">
        <article className="panel risk-panel" id="dashboard" aria-labelledby="risk-title">
          <div className="panel-heading compact">
            <div>
              <p className="eyebrow">Profile health</p>
              <h2 id="risk-title">Risk indicators</h2>
            </div>
          </div>
          <div className="risk-list">
            {analysis.riskIndicators.map((item) => {
              const Icon = icons[item.level] || AlertCircle
              return (
                <div className={`risk-item ${item.level}`} key={item.factor}>
                  <Icon aria-hidden="true" />
                  <div className="risk-body">
                    <div className="risk-label">
                      <strong>{item.factor}</strong>
                      <span className="meta-sep" aria-hidden="true">·</span>
                      <span className={`signal-text ${item.level}`}>{levelLabel[item.level] || item.level}</span>
                    </div>
                    <p>{item.reason}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </article>

        <article className="panel suggestions-panel" aria-labelledby="suggestions-title">
          <div className="panel-heading compact">
            <div>
              <p className="eyebrow">Next steps</p>
              <h2 id="suggestions-title">Prioritized recommendations</h2>
            </div>
            <div className="panel-icon amber"><Lightbulb aria-hidden="true" /></div>
          </div>
          {structuredSuggestions.length > 0 ? (
            <ul className="structured-suggestions">
              {structuredSuggestions.map((item) => (
                <li key={item.id} className={`suggestion-row ${item.priority}`}>
                  <div className="suggestion-head">
                    <strong>{item.title}</strong>
                    <span className={`signal-text ${item.priority}`}>{priorityLabel[item.priority] || item.priority}</span>
                  </div>
                  <p>{item.detail}</p>
                  <small>{item.reason}</small>
                </li>
              ))}
            </ul>
          ) : analysis.suggestions.length ? (
            <ul className="suggestions-list">{analysis.suggestions.map((item) => <li key={item}>{item}</li>)}</ul>
          ) : (
            <div className="inline-empty">
              <p>No additional recommendations right now. Keep monitoring your credit profile regularly.</p>
            </div>
          )}
          <p className="disclaimer">{analysis.disclaimer}</p>
        </article>
      </section>
    </div>
  )
}
