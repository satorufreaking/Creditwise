import { AlertCircle, CheckCircle2, CircleDollarSign, Landmark, Lightbulb, WalletCards } from 'lucide-react'

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
const icons = { high: AlertCircle, medium: AlertCircle, low: CheckCircle2 }

function Metric({ icon: Icon, label, value, detail, tone = '' }) {
  return <article className={`metric-card ${tone}`}><div className="metric-icon"><Icon aria-hidden="true" /></div><p>{label}</p><strong>{value}</strong><span>{detail}</span></article>
}

export default function ProfileDashboard({ data }) {
  const { profile, analysis } = data
  const utilization = analysis.creditUtilization === null ? 'Unavailable' : `${analysis.creditUtilization}%`
  return <>
    <section className="metric-grid" aria-label="Credit profile summary">
      <Metric icon={WalletCards} label="Credit utilization" value={utilization} detail="Outstanding balance / total limit" tone={analysis.creditUtilization >= 75 ? 'warning' : ''} />
      <Metric icon={CircleDollarSign} label="Monthly income" value={inr.format(profile.monthlyIncome)} detail="Reported take-home income" />
      <Metric icon={Landmark} label="Outstanding balance" value={inr.format(profile.outstandingBalance)} detail={`of ${inr.format(profile.totalCreditLimit)} total credit`} />
    </section>
    <section className="insight-grid">
      <article className="panel risk-panel" id="dashboard" aria-labelledby="risk-title"><div className="panel-heading compact"><div><p className="eyebrow">Signals</p><h2 id="risk-title">Risk indicators</h2></div></div><div className="risk-list">{analysis.riskIndicators.map((item) => { const Icon = icons[item.level] || AlertCircle; return <div className={`risk-item ${item.level}`} key={item.factor}><Icon aria-hidden="true" /><div><div className="risk-label"><strong>{item.factor}</strong><span>{item.level}</span></div><p>{item.reason}</p></div></div> })}</div></article>
      <article className="panel suggestions-panel" aria-labelledby="suggestions-title"><div className="panel-heading compact"><div><p className="eyebrow">Next steps</p><h2 id="suggestions-title">Personalized suggestions</h2></div><Lightbulb aria-hidden="true" /></div>{analysis.suggestions.length ? <ul className="suggestions-list">{analysis.suggestions.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="empty-copy">No additional suggestions are available for this profile.</p>}<p className="disclaimer">{analysis.disclaimer}</p></article>
    </section>
  </>
}
