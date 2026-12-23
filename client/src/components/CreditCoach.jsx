import { Bot, CalendarDays, MessageCircle, Send, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'

const actionsFor = (profile, analysis) => {
  const utilization = analysis.creditUtilization
  const missedPayments = profile.missedPaymentsLast12Months
  const applications = profile.recentCreditApplications
  return [
    { day: 'Days 1–3', title: 'Map upcoming due dates', description: missedPayments > 0 ? 'List every due date and set reminders or autopay for each active account.' : 'Review upcoming due dates and keep reminders active for each account.' },
    { day: 'Days 4–10', title: 'Set a balance target', description: utilization === null ? 'Confirm the recorded credit limit for active accounts before setting a balance target.' : utilization >= 30 ? 'Use the simulator to choose an affordable balance target below 30% utilization.' : 'Maintain your current lower-utilization balance and avoid unnecessary new charges.' },
    { day: 'Days 11–20', title: 'Follow your payment plan', description: 'Make planned payments on time and track balances after each payment posts.' },
    { day: 'Days 21–30', title: 'Review new-credit decisions', description: applications >= 3 ? 'Pause nonessential applications and revisit only the credit needs that remain necessary.' : 'Apply for new credit only after comparing options and confirming it is necessary.' },
  ]
}

const coachReply = (message, profile, analysis) => {
  const text = message.toLowerCase()
  const utilization = analysis.creditUtilization
  if (text.includes('utilization') || text.includes('balance')) return utilization === null ? 'Your utilization cannot be calculated while the total credit limit is zero. Confirm that amount before setting a balance target.' : `Your reported utilization is ${utilization}%. ${utilization >= 30 ? 'The simulator can help you explore a balance that moves it below 30%.' : 'Maintaining a lower balance can help keep this utilization signal low.'}`
  if (text.includes('payment') || text.includes('missed')) return profile.missedPaymentsLast12Months > 0 ? `You reported ${profile.missedPaymentsLast12Months} missed payment(s) in the last 12 months. Focus first on every upcoming due date: reminders or autopay can support on-time payments.` : 'No missed payments were reported in the last 12 months. Keep that pattern by reviewing due dates and leaving reminders enabled.'
  if (text.includes('application') || text.includes('apply')) return profile.recentCreditApplications >= 3 ? 'Several recent applications are a caution signal in your plan. Avoid additional applications unless essential, and give existing requests time to settle.' : 'Before a new application, compare options and apply only when necessary. Spacing requests out can reduce unnecessary application activity.'
  return `Your plan prioritizes payment discipline, ${utilization === null ? 'confirming your recorded credit limit' : 'managing your utilization'}, and applying for credit only when necessary. Choose one task from the 30-day plan to start today.`
}

export default function CreditCoach({ profile, analysis }) {
  const [message, setMessage] = useState(''); const [messages, setMessages] = useState([]); const plan = useMemo(() => profile && analysis ? actionsFor(profile, analysis) : [], [profile, analysis])
  if (!profile || !analysis) return <section className="panel coach-panel unavailable" id="credit-coach"><Bot aria-hidden="true" /><div><p className="eyebrow">Credit coach</p><h2>Personal guidance, when your profile is ready</h2><p>Create a credit profile to receive rule-based coaching and a 30-day action plan.</p></div></section>
  const submit = (event) => { event.preventDefault(); const trimmed = message.trim(); if (!trimmed) return; setMessages((current) => [...current, { role: 'user', text: trimmed }, { role: 'coach', text: coachReply(trimmed, profile, analysis) }]); setMessage('') }
  return <section className="panel coach-panel" id="credit-coach" aria-labelledby="coach-title"><div className="panel-heading"><div><p className="eyebrow">Credit coach</p><h2 id="coach-title">Your practical guide</h2><p>Ask about utilization, payments, or credit applications.</p></div><Bot aria-hidden="true" /></div><div className="coach-layout"><div className="coach-chat"><div className="coach-intro"><Sparkles aria-hidden="true" /><p>Based on your saved profile, focus on the most relevant actions first. This is rule-based guidance—not an official score or a guarantee of improvement.</p></div><div className="chat-log" aria-live="polite">{messages.length === 0 ? <p className="chat-placeholder">Try: “How can I manage my utilization?”</p> : messages.map((item, index) => <div className={`chat-message ${item.role}`} key={`${item.role}-${index}`}><strong>{item.role === 'coach' ? 'CreditWise Coach' : 'You'}</strong><p>{item.text}</p></div>)}</div><form className="coach-form" onSubmit={submit}><label className="sr-only" htmlFor="coach-message">Ask CreditWise Coach</label><input id="coach-message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Ask about your credit plan…" /><button type="submit" aria-label="Send message"><Send aria-hidden="true" /></button></form></div><div className="action-plan"><div className="plan-title"><CalendarDays aria-hidden="true" /><div><p className="eyebrow">30-day plan</p><strong>Start with one action today</strong></div></div><ol>{plan.map((item) => <li key={item.day}><span>{item.day}</span><div><strong>{item.title}</strong><p>{item.description}</p></div></li>)}</ol></div></div><p className="coach-note"><MessageCircle aria-hidden="true" /> The coach uses your saved rule-based profile analysis. It does not calculate official credit scores or guarantee outcomes.</p></section>
}
