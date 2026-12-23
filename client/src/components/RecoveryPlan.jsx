import { CheckCircle2, ClipboardCheck, Info } from 'lucide-react'
import { useMemo, useState } from 'react'

const priorityFor = (indicators, factor) => indicators.find((indicator) => indicator.factor === factor)?.level || 'low'
const storageKey = 'creditwise-recovery-progress'
const buildTasks = (profile, analysis) => {
  const indicators = analysis.riskIndicators || []; const utilization = analysis.creditUtilization
  const tasks = [
    { id: 'payments', title: 'Protect every due date', priority: priorityFor(indicators, 'Payment history'), description: profile.missedPaymentsLast12Months > 0 ? 'Set payment reminders or autopay for every active account, then review upcoming due dates.' : 'Keep your on-time payment record going by reviewing upcoming due dates and setting reminders.' },
    { id: 'utilization', title: 'Plan your balance reduction', priority: priorityFor(indicators, 'Credit utilization'), description: utilization === null ? 'Confirm the credit limit recorded for your active accounts before setting a balance-reduction target.' : utilization >= 30 ? 'Use the simulator to explore a balance that brings utilization below 30%, then plan affordable payments toward it.' : 'Maintain your balance below 30% of your total credit limit where possible.' },
    { id: 'applications', title: 'Pause unnecessary credit applications', priority: priorityFor(indicators, 'Recent applications'), description: profile.recentCreditApplications >= 3 ? 'Avoid new applications unless essential and allow time between credit requests.' : 'Before applying for new credit, compare options and apply only when necessary.' },
  ]; const rank = { high: 0, medium: 1, low: 2 }; return tasks.sort((a, b) => rank[a.priority] - rank[b.priority])
}

export default function RecoveryPlan({ profile, analysis }) {
  const tasks = useMemo(() => profile && analysis ? buildTasks(profile, analysis) : [], [profile, analysis]); const [completedByProfile, setCompletedByProfile] = useState(() => { try { return JSON.parse(window.sessionStorage.getItem(storageKey) || '{}') } catch { return {} } })
  if (!profile || !analysis) return <section className="panel recovery-panel unavailable" id="recovery-plan"><Info aria-hidden="true" /><div><p className="eyebrow">Your next steps</p><h2>Recovery plan</h2><p>Create a credit profile to receive a personalized, actionable plan.</p></div></section>
  const completed = completedByProfile[profile._id] || {}; const done = tasks.filter((task) => completed[task.id]).length; const progress = Math.round((done / tasks.length) * 100)
  const toggleTask = (taskId) => { const next = { ...completedByProfile, [profile._id]: { ...completed, [taskId]: !completed[taskId] } }; setCompletedByProfile(next); window.sessionStorage.setItem(storageKey, JSON.stringify(next)) }
  return <section className="panel recovery-panel" id="recovery-plan" aria-labelledby="recovery-title"><div className="panel-heading"><div><p className="eyebrow">Your next steps</p><h2 id="recovery-title">Recovery plan</h2><p>Work through these actions at your own pace. Progress is saved only in this browser session.</p></div><ClipboardCheck aria-hidden="true" /></div><div className="progress-row"><div><strong>{done} of {tasks.length} complete</strong><span>{progress}%</span></div><div className="progress-track" role="progressbar" aria-label="Recovery plan progress" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100"><span style={{ width: `${progress}%` }} /></div></div><div className="recovery-tasks">{tasks.map((task) => <label className={`recovery-task ${task.priority} ${completed[task.id] ? 'done' : ''}`} key={task.id}><input type="checkbox" checked={Boolean(completed[task.id])} onChange={() => toggleTask(task.id)} /><span className="task-check"><CheckCircle2 aria-hidden="true" /></span><span className="task-content"><span className="task-title">{task.title}<em>{task.priority} priority</em></span><span>{task.description}</span></span></label>)}</div></section>
}
