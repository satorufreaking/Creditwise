const fields = [
  ['monthlyIncome', 'Monthly income', 'Your monthly take-home income', '0.01', '0.01'],
  ['totalCreditLimit', 'Total credit limit', 'Combined available credit', '0', '0.01'],
  ['outstandingBalance', 'Outstanding balance', 'Total balance currently due', '0', '0.01'],
  ['missedPaymentsLast12Months', 'Missed payments', 'In the last 12 months', '0', '1'],
  ['activeCreditAccounts', 'Active credit accounts', 'Cards and loans currently active', '0', '1'],
  ['recentCreditApplications', 'Recent credit applications', 'Applications made recently', '0', '1'],
]

export default function CreditProfileForm({ values, errors, isSubmitting, onChange, onSubmit }) {
  return <section className="panel profile-form" id="credit-profile" aria-labelledby="profile-form-title">
    <div className="panel-heading"><div><p className="eyebrow">Your details</p><h2 id="profile-form-title">Update your credit profile</h2><p>Enter accurate details for a transparent, rule-based overview.</p></div></div>
    <form onSubmit={onSubmit} noValidate><div className="form-grid">
      {fields.map(([name, label, hint, min, step]) => <div className="field" key={name}>
        <label htmlFor={name}>{label}</label><span className="field-hint" id={`${name}-hint`}>{hint}</span>
        <input id={name} name={name} type="number" min={min} step={step} inputMode="decimal" value={values[name]} onChange={onChange} aria-describedby={`${name}-hint${errors[name] ? ` ${name}-error` : ''}`} aria-invalid={Boolean(errors[name])} />
        {errors[name] && <span className="field-error" id={`${name}-error`}>{errors[name]}</span>}
      </div>)}
    </div><div className="form-footer"><p>Your information is used only to create this profile view.</p><button className="primary-button" type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving profile…' : 'Save credit profile'}</button></div></form>
  </section>
}
