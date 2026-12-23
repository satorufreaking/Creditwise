import { useMemo, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { ArrowUpRight, Check, ClipboardCheck, Clock, Info } from 'lucide-react'

const priorityFor = (indicators, factor) => indicators.find((indicator) => indicator.factor === factor)?.level || 'low'
const priorityLabel = { high: 'High priority', medium: 'Medium priority', low: 'Low priority' }
const timeframeLabel = { high: 'Immediate focus', medium: 'Next 2 weeks', low: 'Ongoing habit' }
const storageKey = 'creditwise-recovery-progress'

const buildTasks = (profile, analysis) => {
  const indicators = analysis.riskIndicators || []
  const utilization = analysis.creditUtilization
  const summary = analysis.accountSummary
  const highCards = (summary?.accounts || [])
    .filter((a) => a.isCreditCard && a.utilizationPct !== null && a.utilizationPct >= 30)
    .sort((a, b) => b.utilizationPct - a.utilizationPct)
  const loanCount = summary?.loanCount || 0

  let utilizationDesc
  if (utilization === null) {
    utilizationDesc = loanCount > 0
      ? `You have ${loanCount} loan/other account${loanCount === 1 ? '' : 's'} tracked. Add active credit cards in Profile if you want to plan revolving utilization targets.`
      : 'Confirm the credit limit recorded for your active credit cards before setting a balance-reduction target.'
  } else if (highCards.length > 0 && utilization >= 30) {
    utilizationDesc = `Start with ${highCards[0].name} (${highCards[0].utilizationPct}% used). Use the simulator to explore bringing combined card utilization below 30%.`
  } else if (highCards.length > 0) {
    utilizationDesc = `Combined card utilization is ${utilization}%, though ${highCards[0].name} is at ${highCards[0].utilizationPct}%. Lowering it can balance your card usage.`
  } else {
    utilizationDesc = 'Maintain your combined credit card balance below 30% of your card limit where possible.'
  }

  const tasks = [
    {
      id: 'payments',
      title: 'Protect every due date',
      priority: priorityFor(indicators, 'Payment history'),
      description: profile.missedPaymentsLast12Months > 0
        ? 'Set payment reminders or autopay for every active credit card and loan, then review upcoming due dates.'
        : 'Keep your on-time payment record going by reviewing upcoming due dates across all active accounts.',
      actionTo: null,
      actionLabel: null,
    },
    {
      id: 'utilization',
      title: highCards.length > 0 ? 'Lower credit card utilization' : 'Plan your balance reduction',
      priority: priorityFor(indicators, 'Credit utilization'),
      description: utilizationDesc,
      actionTo: '/simulator',
      actionLabel: 'Open simulator',
    },
    {
      id: 'applications',
      title: 'Pause unnecessary credit applications',
      priority: priorityFor(indicators, 'Recent applications'),
      description: profile.recentCreditApplications >= 3
        ? 'Avoid new applications unless essential and allow time between credit requests.'
        : 'Before applying for new credit, compare options and apply only when necessary.',
      actionTo: null,
      actionLabel: null,
    },
  ]
  const rank = { high: 0, medium: 1, low: 2 }
  return tasks.sort((a, b) => rank[a.priority] - rank[b.priority])
}

export default function RecoveryPlan({ profile, analysis }) {
  const tasks = useMemo(() => (profile && analysis ? buildTasks(profile, analysis) : []), [profile, analysis])
  const [completedByProfile, setCompletedByProfile] = useState(() => {
    try { return JSON.parse(window.sessionStorage.getItem(storageKey) || '{}') } catch { return {} }
  })

  if (!profile || !analysis) {
    return (
      <section className="panel recovery-panel unavailable" id="recovery-plan">
        <div className="panel-icon emerald"><Info aria-hidden="true" /></div>
        <div className="empty-state-body">
          <p className="eyebrow">Your next steps</p>
          <h2>Recovery plan</h2>
          <p>Create a credit profile to receive a prioritized, actionable recovery timeline.</p>
          <NavLink className="primary-button welcome-cta" to="/profile">Add credit profile</NavLink>
        </div>
      </section>
    )
  }

  const completed = completedByProfile[profile._id] || {}
  const done = tasks.filter((task) => completed[task.id]).length
  const progress = Math.round((done / tasks.length) * 100)
  const toggleTask = (taskId) => {
    const next = { ...completedByProfile, [profile._id]: { ...completed, [taskId]: !completed[taskId] } }
    setCompletedByProfile(next)
    window.sessionStorage.setItem(storageKey, JSON.stringify(next))
  }

  return (
    <section className="panel recovery-panel" id="recovery-plan" aria-labelledby="recovery-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Your next steps</p>
          <h2 id="recovery-title">Recovery plan</h2>
          <p>Work through these actions in priority order. Progress is saved in this browser session.</p>
        </div>
        <div className="panel-icon emerald"><ClipboardCheck aria-hidden="true" /></div>
      </div>

      <div className="progress-row">
        <div>
          <strong>{done} of {tasks.length} steps complete</strong>
          <span className="progress-pct">{progress}%</span>
        </div>
        <div className="progress-track" role="progressbar" aria-label="Recovery plan progress" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100">
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>

      <ol className="timeline-list" aria-label="Prioritized recovery steps">
        {tasks.map((task, idx) => {
          const isDone = Boolean(completed[task.id])
          const isLast = idx === tasks.length - 1
          return (
            <li className={`timeline-item ${task.priority}${isDone ? ' done' : ''}`} key={task.id}>
              <div className="timeline-rail" aria-hidden="true">
                <button
                  type="button"
                  className="timeline-node"
                  onClick={() => toggleTask(task.id)}
                  aria-label={isDone ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`}
                  aria-pressed={isDone}
                >
                  {isDone ? <Check aria-hidden="true" /> : <span>{idx + 1}</span>}
                </button>
                {!isLast && <span className="timeline-spine" />}
              </div>

              <div className="timeline-content">
                <div className="timeline-meta">
                  <span className="timeline-timeframe">
                    <Clock aria-hidden="true" />
                    {timeframeLabel[task.priority] || 'Suggested'}
                  </span>
                  <span className="meta-sep" aria-hidden="true">·</span>
                  <span className={`signal-text ${task.priority}`}>{priorityLabel[task.priority] || task.priority}</span>
                </div>

                <label className="timeline-toggle">
                  <input
                    type="checkbox"
                    checked={isDone}
                    onChange={() => toggleTask(task.id)}
                  />
                  <span className="timeline-title">{task.title}</span>
                </label>

                <p className="timeline-desc">{task.description}</p>

                <div className="timeline-actions">
                  <button
                    type="button"
                    className="timeline-check-btn"
                    onClick={() => toggleTask(task.id)}
                  >
                    {isDone ? 'Completed — undo' : 'Mark step complete'}
                  </button>
                  {task.actionTo && (
                    <NavLink className="inline-action" to={task.actionTo}>
                      {task.actionLabel} <ArrowUpRight aria-hidden="true" />
                    </NavLink>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
