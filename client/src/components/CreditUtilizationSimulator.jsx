import { useId, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { AlertCircle, Calculator, Gauge, Info, TrendingDown } from 'lucide-react'
import { simulateDebt } from '../api/profile'
import {
  blockNonDigitKeys,
  blockNonDigitPaste,
  filterWholeDigitChange,
  formatINR,
  isWholeRupeeString,
} from '../utils/currency'

const inr = { format: formatINR }
const guidanceFor = (utilization) => utilization < 30 ? ['low', 'Lower utilization range', 'Keeping balances below 30% of available credit can help reduce this utilization signal.'] : utilization < 75 ? ['medium', 'Moderate utilization range', 'Reducing the balance could move your utilization below 30%.'] : ['high', 'Higher utilization range', 'A larger balance reduction may help bring utilization into a lower range.']

const formatDuration = (months) => {
  if (months === null || months === undefined) return 'N/A'
  if (months === 0) return '0 months'
  const years = Math.floor(months / 12)
  const rem = months % 12
  if (years === 0) return `${rem} mo`
  if (rem === 0) return `${years} yr`
  return `${years} yr ${rem} mo`
}

const formatCompactINR = (value) => {
  if (value >= 100000) return `₹${(value / 100000).toFixed(1)}L`
  if (value >= 1000) return `₹${Math.round(value / 1000)}k`
  return `₹${Math.round(value)}`
}

function AmortizationChart({ baseline, accelerated }) {
  const basePts = Array.isArray(baseline?.schedule) ? baseline.schedule : []
  const accelPts = Array.isArray(accelerated?.schedule) ? accelerated.schedule : []
  if (basePts.length < 2) return null

  const width = 640
  const height = 220
  const pad = { top: 16, right: 18, bottom: 32, left: 54 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom

  const maxMonth = Math.max(
    basePts[basePts.length - 1]?.month || 1,
    accelPts[accelPts.length - 1]?.month || 0,
    1
  )
  const maxBalance = Math.max(
    basePts[0]?.balance || 1,
    accelPts[0]?.balance || 0,
    1
  )

  const xOf = (month) => pad.left + (month / maxMonth) * innerW
  const yOf = (bal) => pad.top + innerH - (bal / maxBalance) * innerH
  const toPath = (pts) => pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(p.month).toFixed(1)} ${yOf(p.balance).toFixed(1)}`).join(' ')
  const toArea = (pts) => {
    if (pts.length < 2) return ''
    const lastX = xOf(pts[pts.length - 1].month).toFixed(1)
    const firstX = xOf(pts[0].month).toFixed(1)
    const baseY = (pad.top + innerH).toFixed(1)
    return `${toPath(pts)} L ${lastX} ${baseY} L ${firstX} ${baseY} Z`
  }

  const yTicks = [0, 0.5, 1].map((t) => ({ value: maxBalance * t, y: yOf(maxBalance * t) }))
  const xTicks = [0, Math.round(maxMonth / 2), maxMonth]

  return (
    <div className="amort-chart-card">
      <div className="amort-chart-head">
        <div>
          <strong>Remaining balance over time</strong>
          <span>Based on backend monthly amortization schedule</span>
        </div>
        <div className="amort-legend">
          <span className="legend-item"><i className="legend-line baseline" />Current plan</span>
          {accelPts.length >= 2 && (
            <span className="legend-item"><i className="legend-line accelerated" />With extra payment</span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="amort-svg"
        role="img"
        aria-label="Amortization chart showing remaining debt balance over months"
      >
        {yTicks.map((tick) => (
          <g key={tick.value}>
            <line x1={pad.left} y1={tick.y} x2={width - pad.right} y2={tick.y} stroke="#e2e8f0" strokeDasharray={tick.value === 0 ? undefined : '4 4'} />
            <text x={pad.left - 8} y={tick.y + 4} textAnchor="end" className="amort-axis-label">
              {formatCompactINR(tick.value)}
            </text>
          </g>
        ))}

        {xTicks.map((m) => (
          <text key={m} x={xOf(m)} y={height - 10} textAnchor={m === 0 ? 'start' : m === maxMonth ? 'end' : 'middle'} className="amort-axis-label">
            {m === 0 ? 'Start' : `Mo ${m}`}
          </text>
        ))}

        <path d={toArea(basePts)} fill="rgba(15, 91, 216, 0.07)" />
        <path d={toPath(basePts)} fill="none" stroke="#334155" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

        {accelPts.length >= 2 && (
          <>
            <path d={toArea(accelPts)} fill="rgba(15, 118, 110, 0.1)" />
            <path d={toPath(accelPts)} fill="none" stroke="#0f766e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
      </svg>
    </div>
  )
}

function DebtRepaymentSimulator({ accounts, defaultDebt }) {
  const [selectedAccountId, setSelectedAccountId] = useState('')
  const [inputs, setInputs] = useState({
    outstandingDebt: defaultDebt > 0 ? String(defaultDebt) : '',
    annualInterestRatePct: '',
    monthlyRepayment: '',
    extraMonthlyPayment: '',
  })
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const debtAccounts = (accounts || []).filter((a) => a.outstandingBalance > 0)

  const handleAccountPick = (event) => {
    const id = event.target.value
    setSelectedAccountId(id)
    setError('')
    setResult(null)
    if (!id) {
      setInputs((curr) => ({
        ...curr,
        outstandingDebt: defaultDebt > 0 ? String(defaultDebt) : '',
        annualInterestRatePct: '',
      }))
      return
    }
    const acct = debtAccounts.find((a) => (a._id || `${a.name}|${a.type}`) === id)
    if (acct) {
      setInputs((curr) => ({
        ...curr,
        outstandingDebt: String(acct.outstandingBalance),
        annualInterestRatePct: typeof acct.interestRatePct === 'number' && Number.isFinite(acct.interestRatePct)
          ? String(acct.interestRatePct)
          : '',
      }))
    }
  }

  const handleChange = ({ target: { name, value } }) => {
    if (name !== 'annualInterestRatePct') {
      const filtered = filterWholeDigitChange(value, inputs[name])
      if (filtered === null) return
      setInputs((current) => ({ ...current, [name]: filtered }))
      setError('')
      return
    }
    setInputs((current) => ({ ...current, [name]: value }))
    setError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    setResult(null)

    const debtRaw = String(inputs.outstandingDebt ?? '').trim()
    const paymentRaw = String(inputs.monthlyRepayment ?? '').trim()
    const extraRaw = String(inputs.extraMonthlyPayment ?? '').trim()
    const debt = Number(debtRaw)
    const rate = Number(inputs.annualInterestRatePct)
    const payment = Number(paymentRaw)
    const extra = extraRaw === '' ? 0 : Number(extraRaw)

    if (!debtRaw) {
      return setError('Enter an outstanding debt greater than ₹0.')
    }
    if (!isWholeRupeeString(debtRaw)) {
      return setError('Outstanding debt must be whole rupees only (no decimals).')
    }
    if (!Number.isFinite(debt) || debt <= 0) {
      return setError('Enter an outstanding debt greater than ₹0.')
    }
    if (inputs.annualInterestRatePct === '' || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      return setError('Enter your annual interest rate (0% to 100%). We do not guess rates.')
    }
    if (!paymentRaw) {
      return setError('Enter a monthly repayment amount greater than ₹0.')
    }
    if (!isWholeRupeeString(paymentRaw)) {
      return setError('Monthly repayment must be whole rupees only (no decimals).')
    }
    if (!Number.isFinite(payment) || payment <= 0) {
      return setError('Enter a monthly repayment amount greater than ₹0.')
    }
    if (extraRaw !== '' && !isWholeRupeeString(extraRaw)) {
      return setError('Additional monthly payment must be whole rupees only (no decimals).')
    }
    if (!Number.isFinite(extra) || extra < 0) {
      return setError('Additional monthly payment cannot be negative.')
    }

    setBusy(true)
    try {
      const { data } = await simulateDebt({
        outstandingDebt: debt,
        annualInterestRatePct: rate,
        monthlyRepayment: payment,
        extraMonthlyPayment: extra,
      })
      setResult(data)
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Could not run the debt repayment simulation.')
    } finally {
      setBusy(false)
    }
  }

  const maxMonths = result && result.baseline.payable
    ? Math.max(result.baseline.monthsToPayoff || 1, result.accelerated?.monthsToPayoff || 0, 1)
    : 1

  return (
    <section className="panel debt-sim-panel" id="debt-simulator" aria-labelledby="debt-sim-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Repayment planner</p>
          <h2 id="debt-sim-title">Debt repayment simulator</h2>
          <p>Compare baseline vs. accelerated payoff duration, total interest, and balance curve using your own interest rate.</p>
        </div>
        <div className="panel-icon cobalt"><Calculator aria-hidden="true" /></div>
      </div>

      {error && (
        <div className="alert-banner" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        {debtAccounts.length > 0 && (
          <div className="field sim-account-picker">
            <label htmlFor="sim-account-select">Prefill from a saved account (optional)</label>
            <select id="sim-account-select" value={selectedAccountId} onChange={handleAccountPick}>
              <option value="">Total debt across all accounts ({inr.format(defaultDebt)})</option>
              {debtAccounts.map((acct) => {
                const value = acct._id || `${acct.name}|${acct.type}`
                const aprNote = typeof acct.interestRatePct === 'number' && Number.isFinite(acct.interestRatePct)
                  ? ` · ${acct.interestRatePct}% APR`
                  : ''
                return (
                  <option key={value} value={value}>
                    {acct.name} ({acct.type}) — {inr.format(acct.outstandingBalance)}{aprNote}
                  </option>
                )
              })}
            </select>
          </div>
        )}
        <div className="debt-form-grid">
          <div className="field">
            <label htmlFor="debt-outstanding">Outstanding debt (₹)</label>
            <input id="debt-outstanding" name="outstandingDebt" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={inputs.outstandingDebt} onKeyDown={blockNonDigitKeys} onPaste={blockNonDigitPaste} onChange={handleChange} placeholder="e.g. 35000" />
          </div>
          <div className="field">
            <label htmlFor="debt-rate">Annual interest rate (%)</label>
            <input id="debt-rate" name="annualInterestRatePct" type="number" min="0" max="100" step="0.01" inputMode="decimal" value={inputs.annualInterestRatePct} onChange={handleChange} placeholder="e.g. 18.5" />
          </div>
          <div className="field">
            <label htmlFor="debt-payment">Monthly repayment (₹)</label>
            <input id="debt-payment" name="monthlyRepayment" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={inputs.monthlyRepayment} onKeyDown={blockNonDigitKeys} onPaste={blockNonDigitPaste} onChange={handleChange} placeholder="e.g. 3000" />
          </div>
          <div className="field">
            <label htmlFor="debt-extra">Extra monthly payment (₹)</label>
            <input id="debt-extra" name="extraMonthlyPayment" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" value={inputs.extraMonthlyPayment} onKeyDown={blockNonDigitKeys} onPaste={blockNonDigitPaste} onChange={handleChange} placeholder="Optional, e.g. 1000" />
          </div>
        </div>
        <div className="form-footer">
          <p>Uses exact backend amortization math. No interest rates are assumed automatically.</p>
          <button className="primary-button" type="submit" disabled={busy}>
            {busy ? 'Calculating…' : 'Calculate payoff'}
          </button>
        </div>
      </form>

      {result && (
        <div className="debt-results" aria-live="polite">
          {result.comparison && (
            <div className="debt-comparison-banner">
              <TrendingDown aria-hidden="true" />
              <span>
                <strong>Estimated savings:</strong>{' '}
                {inr.format(result.comparison.interestSaved)} saved in interest ·{' '}
                {formatDuration(result.comparison.monthsSaved)} faster payoff
              </span>
            </div>
          )}

          <div className={`debt-scenario-card${!result.baseline.payable ? ' warning' : ''}`}>
            <span className="debt-card-label">Current plan · {inr.format(result.inputs.monthlyRepayment)}/mo</span>
            {result.baseline.payable ? (
              <>
                <div className="debt-bar-track" aria-hidden="true">
                  <span className="debt-bar-fill baseline" style={{ width: `${Math.round((result.baseline.monthsToPayoff / maxMonths) * 100)}%` }} />
                </div>
                <dl>
                  <div><dt>Payoff duration</dt><dd>{formatDuration(result.baseline.monthsToPayoff)}</dd></div>
                  <div><dt>Estimated interest</dt><dd>{inr.format(result.baseline.totalInterestPaid)}</dd></div>
                  <div><dt>Total repayment</dt><dd>{inr.format(result.baseline.totalRepayment)}</dd></div>
                </dl>
              </>
            ) : (
              <p className="debt-unpayable">{result.baseline.reason}</p>
            )}
          </div>

          {result.accelerated && (
            <div className={`debt-scenario-card accelerated${!result.accelerated.payable ? ' warning' : ''}`}>
              <span className="debt-card-label">Accelerated plan · +{inr.format(result.inputs.extraMonthlyPayment)}/mo</span>
              {result.accelerated.payable ? (
                <>
                  <div className="debt-bar-track" aria-hidden="true">
                    <span className="debt-bar-fill accelerated" style={{ width: `${Math.round((result.accelerated.monthsToPayoff / maxMonths) * 100)}%` }} />
                  </div>
                  <dl>
                    <div><dt>Payoff duration</dt><dd>{formatDuration(result.accelerated.monthsToPayoff)}</dd></div>
                    <div><dt>Estimated interest</dt><dd>{inr.format(result.accelerated.totalInterestPaid)}</dd></div>
                    <div><dt>Total repayment</dt><dd>{inr.format(result.accelerated.totalRepayment)}</dd></div>
                  </dl>
                </>
              ) : (
                <p className="debt-unpayable">{result.accelerated.reason}</p>
              )}
            </div>
          )}

          {result.baseline.payable && (
            <AmortizationChart baseline={result.baseline} accelerated={result.accelerated} />
          )}

          <p className="simulator-note">{result.assumptions}</p>
        </div>
      )}
    </section>
  )
}

export default function CreditUtilizationSimulator({ profile, analysis }) {
  const sliderId = useId()
  const summary = analysis?.accountSummary
  const limit = summary ? summary.totalCardLimit : profile?.totalCreditLimit
  const savedBalance = summary ? summary.totalCardBalance : profile?.outstandingBalance
  const totalDebt = summary ? summary.totalOutstandingDebt : (profile?.outstandingBalance || 0)
  const loanCount = summary ? summary.loanCount : 0
  const accounts = summary ? summary.accounts : []
  const available = Number.isFinite(limit) && limit > 0 && Number.isFinite(savedBalance)
  const [simulation, setSimulation] = useState(() => ({ profileId: profile?._id, balance: available ? Math.min(Math.max(savedBalance, 0), limit) : 0 }))
  const balance = simulation.profileId === profile?._id ? Math.min(Math.max(simulation.balance, 0), limit || 0) : Math.min(Math.max(savedBalance || 0, 0), limit || 0)

  const current = available ? (savedBalance / limit) * 100 : 0
  const simulated = available ? (balance / limit) * 100 : 0
  const [level, title, message] = guidanceFor(simulated)
  const step = available ? Math.max(1, Math.round(limit / 100)) : 1

  return (
    <div className="simulator-stack">
      {!profile || !available ? (
        <section className="panel simulator-panel unavailable" id="simulator">
          <div className="panel-icon cobalt"><Info aria-hidden="true" /></div>
          <div className="empty-state-body">
            <p className="eyebrow">Credit cards only</p>
            <h2>Credit card utilization simulator</h2>
            <p>
              {profile
                ? loanCount > 0
                  ? 'Loans are excluded from credit card utilization. Add at least one credit card with a limit above ₹0 to simulate utilization.'
                  : 'Add at least one credit card with a limit greater than ₹0 before utilization can be simulated.'
                : 'Create a credit profile to simulate how a different card balance changes your utilization.'}
            </p>
            <NavLink className="primary-button welcome-cta" to="/profile">{profile ? 'Manage credit accounts' : 'Add credit profile'}</NavLink>
          </div>
        </section>
      ) : (
        <section className="panel simulator-panel" id="simulator" aria-labelledby="simulator-title">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Credit cards only</p>
              <h2 id="simulator-title">Credit card utilization simulator</h2>
              <p>
                Explore how changing your combined credit card balance affects revolving utilization without modifying your saved profile.
                {loanCount > 0 ? ' Loans are excluded from this calculation.' : ''}
              </p>
            </div>
            <div className="panel-icon cobalt"><Gauge aria-hidden="true" /></div>
          </div>

          <div className="simulator-results" aria-live="polite">
            <div className="sim-stat">
              <span>Current card utilization</span>
              <strong>{current.toFixed(1)}%</strong>
              <small>{inr.format(savedBalance)} card balance</small>
            </div>
            <div className="sim-stat simulated-result">
              <span>Simulated card utilization</span>
              <strong>{simulated.toFixed(1)}%</strong>
              <small>{inr.format(balance)} card balance</small>
            </div>
          </div>

          <div className="slider-control">
            <div className="slider-label">
              <label htmlFor={sliderId}>Simulated combined card balance</label>
              <strong>{inr.format(balance)}</strong>
            </div>
            <input
              id={sliderId}
              type="range"
              min="0"
              max={limit}
              step={step}
              value={balance}
              onChange={(event) => setSimulation({ profileId: profile._id, balance: Number(event.target.value) })}
              aria-describedby={`${sliderId}-description`}
            />
            <div className="slider-range">
              <span>₹0</span>
              <span>30% target ({inr.format(Math.round(limit * 0.3))})</span>
              <span>{inr.format(limit)} card limit</span>
            </div>
          </div>

          <div className={`simulation-guidance ${level}`} id={`${sliderId}-description`}>
            <strong>{title}</strong>
            <p>{message}</p>
          </div>
          <p className="simulator-note">This simulator is for planning only. It does not change your saved data or predict an official credit score.</p>
        </section>
      )}

      <DebtRepaymentSimulator accounts={accounts} defaultDebt={totalDebt} />
    </div>
  )
}
