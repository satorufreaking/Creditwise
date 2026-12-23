import { useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Info,
  Landmark,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'

import {
  blockNonDigitKeys,
  blockNonDigitPaste,
  filterWholeDigitChange,
  formatINR,
  hasFractionalPart,
  isWholeRupeeString,
} from '../utils/currency'

const ACCOUNT_TYPES = ['Credit Card', 'Personal Loan', 'Home Loan', 'Auto Loan', 'Other']

const activityFields = [
  ['missedPaymentsLast12Months', 'Missed payments', 'In the last 12 months'],
  ['recentCreditApplications', 'Recent credit applications', 'Applications made recently'],
]

const optionalNumberFields = [
  ['monthlyExpenses', 'Monthly expenses (₹)', 'Optional — rent, food, utilities'],
  ['monthlyEMIPayments', 'Monthly EMI payments (₹)', 'Optional — total loan EMIs per month'],
  ['monthlySavings', 'Monthly savings (₹)', 'Optional — amount saved each month'],
]

const emptyAccountDraft = {
  name: '',
  type: 'Credit Card',
  creditLimit: '',
  outstandingBalance: '',
  interestRatePct: '',
}

function WholeNumberField({ name, label, hint, value, error, onChange, placeholder }) {
  const handleInputChange = (event) => {
    const filtered = filterWholeDigitChange(event.target.value, value)
    if (filtered === null) return
    onChange({ target: { name, value: filtered } })
  }

  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {hint && <span className="field-hint" id={`${name}-hint`}>{hint}</span>}
      <input
        id={name}
        name={name}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onKeyDown={blockNonDigitKeys}
        onPaste={blockNonDigitPaste}
        onChange={handleInputChange}
        aria-describedby={`${hint ? `${name}-hint` : ''}${error ? ` ${name}-error` : ''}`.trim() || undefined}
        aria-invalid={Boolean(error)}
      />
      {error && <span className="field-error" id={`${name}-error`}>{error}</span>}
    </div>
  )
}

function DecimalRateField({ name, label, hint, value, error, onChange, placeholder }) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {hint && <span className="field-hint" id={`${name}-hint`}>{hint}</span>}
      <input
        id={name}
        name={name}
        type="number"
        min="0"
        max="100"
        step="0.01"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={onChange}
        aria-describedby={`${hint ? `${name}-hint` : ''}${error ? ` ${name}-error` : ''}`.trim() || undefined}
        aria-invalid={Boolean(error)}
      />
      {error && <span className="field-error" id={`${name}-error`}>{error}</span>}
    </div>
  )
}

const summarizeLocalAccounts = (accounts) => {
  const cards = accounts.filter((a) => a.type === 'Credit Card')
  const loans = accounts.filter((a) => a.type !== 'Credit Card')
  const totalCardLimit = cards.reduce((sum, a) => sum + (Number(a.creditLimit) || 0), 0)
  const totalCardBalance = cards.reduce((sum, a) => sum + (Number(a.outstandingBalance) || 0), 0)
  const totalLoanBalance = loans.reduce((sum, a) => sum + (Number(a.outstandingBalance) || 0), 0)
  const combinedUtil = totalCardLimit > 0 ? Number(((totalCardBalance / totalCardLimit) * 100).toFixed(2)) : null
  const availableRevolving = totalCardLimit > 0 ? Math.max(0, totalCardLimit - totalCardBalance) : 0
  return {
    totalCardLimit,
    totalCardBalance,
    totalLoanBalance,
    totalDebt: totalCardBalance + totalLoanBalance,
    combinedUtil,
    availableRevolving,
  }
}

const validateDraft = (draft, existingAccounts, editingKey) => {
  const errs = {}
  const name = draft.name.trim()
  const isCard = draft.type === 'Credit Card'

  if (!name) errs.name = 'Enter an account or bank name.'
  else if (name.length > 80) errs.name = 'Account name must be 80 characters or fewer.'

  if (!ACCOUNT_TYPES.includes(draft.type)) {
    errs.type = 'Choose a valid account type.'
  }

  const dup = existingAccounts.some((acct) => {
    const key = acct._id || acct.localId
    if (editingKey && key === editingKey) return false
    return acct.name.trim().toLowerCase() === name.toLowerCase() && acct.type === draft.type
  })
  if (name && dup) {
    errs.name = `Duplicate "${name}" (${draft.type}) account.`
  }

  const balanceRaw = String(draft.outstandingBalance ?? '').trim()
  const balanceNum = balanceRaw === '' ? NaN : Number(balanceRaw)
  if (balanceRaw === '') {
    errs.outstandingBalance = 'Enter a whole-rupee balance.'
  } else if (!isWholeRupeeString(balanceRaw)) {
    errs.outstandingBalance = balanceRaw.includes('.')
      ? 'Enter whole rupees only (no decimals).'
      : 'Enter digits only (no negative signs or symbols).'
  } else if (!Number.isFinite(balanceNum) || balanceNum < 0) {
    errs.outstandingBalance = 'Enter a non-negative whole-rupee balance.'
  }

  const limitRaw = draft.creditLimit !== null && draft.creditLimit !== undefined ? String(draft.creditLimit).trim() : ''
  const hasLimit = limitRaw !== ''
  const limitNum = hasLimit ? Number(limitRaw) : undefined
  if (isCard) {
    if (!hasLimit) {
      errs.creditLimit = 'Credit limit greater than ₹0 is required for credit cards.'
    } else if (!isWholeRupeeString(limitRaw)) {
      errs.creditLimit = limitRaw.includes('.')
        ? 'Enter whole rupees only (no decimals).'
        : 'Enter digits only (no negative signs or symbols).'
    } else if (!Number.isFinite(limitNum) || limitNum <= 0) {
      errs.creditLimit = 'Credit limit greater than ₹0 is required for credit cards.'
    } else if (Number.isFinite(balanceNum) && Number.isInteger(balanceNum) && balanceNum > limitNum) {
      errs.outstandingBalance = 'Card balance cannot exceed its credit limit.'
    }
  } else if (hasLimit) {
    if (!isWholeRupeeString(limitRaw)) {
      errs.creditLimit = limitRaw.includes('.')
        ? 'Enter whole rupees only (no decimals).'
        : 'Enter digits only (no negative signs or symbols).'
    } else if (!Number.isFinite(limitNum) || limitNum < 0) {
      errs.creditLimit = 'Credit limit cannot be negative.'
    }
  }

  const hasRate = draft.interestRatePct !== '' && draft.interestRatePct !== null && draft.interestRatePct !== undefined
  const rateNum = hasRate ? Number(draft.interestRatePct) : undefined
  if (hasRate && (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100)) {
    errs.interestRatePct = 'Enter an interest rate between 0% and 100%.'
  }

  return { errs, isValid: Object.keys(errs).length === 0 }
}

const toPayload = (draft) => {
  const payload = {
    name: draft.name.trim(),
    type: draft.type,
    outstandingBalance: Number(draft.outstandingBalance),
  }
  if (draft.creditLimit !== '' && draft.creditLimit !== null && draft.creditLimit !== undefined) {
    payload.creditLimit = Number(draft.creditLimit)
  }
  if (draft.interestRatePct !== '' && draft.interestRatePct !== null && draft.interestRatePct !== undefined) {
    payload.interestRatePct = Number(draft.interestRatePct)
  }
  return payload
}

export default function CreditProfileForm({
  profile,
  values,
  accounts,
  errors,
  formError,
  isSubmitting,
  accountBusy,
  onChange,
  onSubmit,
  onAddAccount,
  onUpdateAccount,
  onDeleteAccount,
}) {
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingKey, setEditingKey] = useState(null)
  const [draft, setDraft] = useState(emptyAccountDraft)
  const [draftErrors, setDraftErrors] = useState({})
  const [confirmDeleteKey, setConfirmDeleteKey] = useState(null)
  const [accountNotice, setAccountNotice] = useState('')
  const [accountError, setAccountError] = useState('')

  const hasSavedProfile = Boolean(profile?._id)
  const summary = useMemo(() => summarizeLocalAccounts(accounts), [accounts])

  const openAdd = () => {
    setEditingKey(null)
    setDraft(emptyAccountDraft)
    setDraftErrors({})
    setAccountError('')
    setAccountNotice('')
    setConfirmDeleteKey(null)
    setEditorOpen(true)
  }

  const openEdit = (acct) => {
    const key = acct._id || acct.localId
    setEditingKey(key)
    setDraft({
      name: acct.name || '',
      type: acct.type || 'Credit Card',
      creditLimit: acct.creditLimit !== null && acct.creditLimit !== undefined ? String(acct.creditLimit) : '',
      outstandingBalance: acct.outstandingBalance !== null && acct.outstandingBalance !== undefined ? String(acct.outstandingBalance) : '',
      interestRatePct: acct.interestRatePct !== null && acct.interestRatePct !== undefined ? String(acct.interestRatePct) : '',
    })
    const errs = {}
    const bal = Number(acct.outstandingBalance)
    if (Number.isFinite(bal) && !Number.isInteger(bal)) {
      errs.outstandingBalance = 'Saved balance contains decimals. Enter whole rupees only before saving.'
    }
    if (acct.creditLimit !== null && acct.creditLimit !== undefined && !Number.isInteger(Number(acct.creditLimit))) {
      errs.creditLimit = 'Saved limit contains decimals. Enter whole rupees only before saving.'
    }
    setDraftErrors(errs)
    setAccountError('')
    setAccountNotice('')
    setConfirmDeleteKey(null)
    setEditorOpen(true)
  }

  const closeEditor = () => {
    setEditorOpen(false)
    setEditingKey(null)
    setDraft(emptyAccountDraft)
    setDraftErrors({})
  }

  const handleDraftChange = ({ target: { name, value } }) => {
    setDraft((curr) => ({ ...curr, [name]: value }))
    setDraftErrors((curr) => ({ ...curr, [name]: undefined }))
    setAccountError('')
  }

  const handleSaveAccount = async () => {
    const { errs, isValid } = validateDraft(draft, accounts, editingKey)
    if (!isValid) {
      setDraftErrors(errs)
      return
    }

    const payload = toPayload(draft)
    setAccountError('')
    setAccountNotice('')

    try {
      if (editingKey) {
        await onUpdateAccount(editingKey, payload)
        setAccountNotice(hasSavedProfile ? `"${payload.name}" updated and saved.` : `"${payload.name}" updated in draft.`)
      } else {
        await onAddAccount(payload)
        setAccountNotice(hasSavedProfile ? `"${payload.name}" added and saved.` : `"${payload.name}" added. Click Save credit profile when done.`)
      }
      closeEditor()
    } catch (err) {
      const details = err?.response?.data?.details
      if (Array.isArray(details) && details.length) {
        setDraftErrors(Object.fromEntries(details.map(({ field, message }) => [field, message])))
      }
      setAccountError(err?.response?.data?.error || err?.message || 'Could not save this account.')
    }
  }

  const handleConfirmDelete = async (acct) => {
    const key = acct._id || acct.localId
    setAccountError('')
    setAccountNotice('')
    try {
      await onDeleteAccount(key)
      setConfirmDeleteKey(null)
      if (editingKey === key) closeEditor()
      setAccountNotice(hasSavedProfile ? `"${acct.name}" removed from your profile.` : `"${acct.name}" removed from draft.`)
    } catch (err) {
      setAccountError(err?.response?.data?.error || err?.message || 'Could not delete this account.')
    }
  }

  return (
    <section className="panel profile-form" id="credit-profile" aria-labelledby="profile-form-title">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">Your details</p>
          <h2 id="profile-form-title">Update your credit profile</h2>
          <p>Track each credit card and loan individually. Loans are excluded from credit card utilization but included in total debt.</p>
        </div>
      </div>

      {profile?.migratedFromLegacy && (
        <div className="migration-banner" role="status">
          <Info aria-hidden="true" />
          <span>Your previous combined balance and limit were safely migrated into a single Credit Card entry. Edit it or add your individual cards and loans anytime.</span>
        </div>
      )}

      {formError && (
        <div className="alert-banner" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>{formError}</span>
        </div>
      )}

      <div className="form-section" role="group" aria-labelledby="section-accounts-title">
        <div className="form-section-head">
          <div className="form-section-title">
            <span className="form-section-num" aria-hidden="true">01</span>
            <h3 id="section-accounts-title">Credit accounts</h3>
          </div>
          <button
            type="button"
            className="secondary-button compact-btn"
            onClick={openAdd}
            disabled={accountBusy}
          >
            <Plus aria-hidden="true" />
            Add account
          </button>
        </div>

        {accountError && (
          <div className="alert-banner" role="alert">
            <AlertCircle aria-hidden="true" />
            <span>{accountError}</span>
          </div>
        )}

        {accountNotice && (
          <div className="success-banner" role="status">
            <CheckCircle2 aria-hidden="true" />
            <span>{accountNotice}</span>
            <button type="button" className="banner-dismiss" onClick={() => setAccountNotice('')} aria-label="Dismiss account notification">
              <X aria-hidden="true" />
            </button>
          </div>
        )}

        {errors.accounts && <p className="field-error">{errors.accounts}</p>}

        {editorOpen && (
          <div className="account-editor" role="form" aria-label={editingKey ? 'Edit credit account' : 'Add credit account'}>
            <div className="account-editor-head">
              <strong>{editingKey ? 'Edit account' : 'New credit account'}</strong>
              <button type="button" className="icon-ghost-btn" onClick={closeEditor} aria-label="Close account form">
                <X aria-hidden="true" />
              </button>
            </div>
            <div className="account-editor-grid">
              <div className="field">
                <label htmlFor="acct-name">Account / bank name</label>
                <input
                  id="acct-name"
                  name="name"
                  type="text"
                  maxLength={80}
                  value={draft.name}
                  onChange={handleDraftChange}
                  placeholder="e.g. HDFC Millennia"
                  aria-invalid={Boolean(draftErrors.name)}
                />
                {draftErrors.name && <span className="field-error">{draftErrors.name}</span>}
              </div>

              <div className="field">
                <label htmlFor="acct-type">Account type</label>
                <select
                  id="acct-type"
                  name="type"
                  value={draft.type}
                  onChange={handleDraftChange}
                  aria-invalid={Boolean(draftErrors.type)}
                >
                  {ACCOUNT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
                {draftErrors.type && <span className="field-error">{draftErrors.type}</span>}
              </div>

              <WholeNumberField
                name="outstandingBalance"
                label="Outstanding balance (₹)"
                hint="Whole rupees only"
                value={draft.outstandingBalance}
                error={draftErrors.outstandingBalance}
                placeholder="e.g. 15000"
                onChange={handleDraftChange}
              />

              <WholeNumberField
                name="creditLimit"
                label={draft.type === 'Credit Card' ? 'Credit limit (₹) *' : 'Credit limit (₹, optional)'}
                hint={draft.type === 'Credit Card' ? 'Required · whole rupees only' : 'Not used for card utilization'}
                value={draft.creditLimit}
                error={draftErrors.creditLimit}
                placeholder={draft.type === 'Credit Card' ? 'e.g. 50000' : 'Not applicable'}
                onChange={handleDraftChange}
              />

              <DecimalRateField
                name="interestRatePct"
                label="Interest rate (% APR, optional)"
                hint="Decimals allowed · leave blank if unsure"
                value={draft.interestRatePct}
                error={draftErrors.interestRatePct}
                placeholder="e.g. 18.5"
                onChange={handleDraftChange}
              />
            </div>

            <div className="account-editor-actions">
              <button type="button" className="secondary-button" onClick={closeEditor} disabled={accountBusy}>
                Cancel
              </button>
              <button type="button" className="primary-button" onClick={handleSaveAccount} disabled={accountBusy}>
                {accountBusy ? 'Saving…' : editingKey ? 'Save changes' : 'Add account'}
              </button>
            </div>
          </div>
        )}

        {accounts.length === 0 ? (
          <div className="accounts-empty">
            <p>No credit accounts added yet. Add your credit cards and loans to calculate individual and combined utilization accurately.</p>
            {!editorOpen && (
              <button type="button" className="secondary-button compact-btn" onClick={openAdd}>
                <Plus aria-hidden="true" />
                Add your first account
              </button>
            )}
          </div>
        ) : (
          <ul className="account-list" aria-label="Your credit accounts">
            {accounts.map((acct) => {
              const key = acct._id || acct.localId
              const isCard = acct.type === 'Credit Card'
              const limit = Number(acct.creditLimit) || 0
              const balance = Number(acct.outstandingBalance) || 0
              const utilPct = isCard && limit > 0 ? Number(((balance / limit) * 100).toFixed(1)) : null
              const tone = utilPct === null ? '' : utilPct >= 75 ? 'high' : utilPct >= 30 ? 'medium' : 'ok'
              const isConfirming = confirmDeleteKey === key

              return (
                <li className="account-row" key={key}>
                  <div className={`account-row-icon${isCard ? ' card' : ' loan'}`} aria-hidden="true">
                    {isCard ? <CreditCard /> : <Landmark />}
                  </div>

                  <div className="account-row-main">
                    <div className="account-row-title">
                      <strong>{acct.name}</strong>
                      <span className="meta-sep" aria-hidden="true">·</span>
                      <span className="account-type-label">{acct.type}</span>
                      {typeof acct.interestRatePct === 'number' && Number.isFinite(acct.interestRatePct) && (
                        <>
                          <span className="meta-sep" aria-hidden="true">·</span>
                          <span className="account-apr">{acct.interestRatePct}% APR</span>
                        </>
                      )}
                    </div>

                    {isCard && utilPct !== null ? (
                      <div className="account-util-inline">
                        <div className="ratio-track" aria-hidden="true">
                          <span className={`ratio-fill ${tone}`} style={{ width: `${Math.min(100, Math.max(0, utilPct))}%` }} />
                        </div>
                        <span className={`signal-text ${tone === 'ok' ? 'low' : tone}`}>{utilPct}% used</span>
                      </div>
                    ) : (
                      <p className="account-loan-note">Excluded from credit card utilization</p>
                    )}
                    {(hasFractionalPart(acct.outstandingBalance) || hasFractionalPart(acct.creditLimit)) && (
                      <p className="field-error">Saved value has decimals. Edit to whole rupees.</p>
                    )}
                  </div>

                  <div className="account-row-figures">
                    <strong>{formatINR(balance)}</strong>
                    <small>{isCard && limit > 0 ? `of ${formatINR(limit)} limit` : 'Outstanding balance'}</small>
                  </div>

                  <div className="account-row-actions">
                    {isConfirming ? (
                      <div className="inline-delete-confirm">
                        <button type="button" className="danger-mini-btn" onClick={() => handleConfirmDelete(acct)} disabled={accountBusy}>
                          Delete
                        </button>
                        <button type="button" className="ghost-mini-btn" onClick={() => setConfirmDeleteKey(null)} disabled={accountBusy}>
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <button type="button" className="icon-ghost-btn" onClick={() => openEdit(acct)} aria-label={`Edit ${acct.name}`} title="Edit">
                          <Pencil aria-hidden="true" />
                        </button>
                        <button type="button" className="icon-ghost-btn danger" onClick={() => setConfirmDeleteKey(key)} aria-label={`Delete ${acct.name}`} title="Delete">
                          <Trash2 aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <div className="accounts-summary-bar" aria-label="Account totals">
          <div>
            <span>Card utilization</span>
            <strong>{summary.combinedUtil === null ? 'N/A' : `${summary.combinedUtil}%`}</strong>
          </div>
          <div>
            <span>Available credit</span>
            <strong>{formatINR(summary.availableRevolving)}</strong>
          </div>
          <div>
            <span>Total debt (all)</span>
            <strong>{formatINR(summary.totalDebt)}</strong>
          </div>
          <div>
            <span>Accounts</span>
            <strong>{accounts.length}</strong>
          </div>
        </div>
      </div>

      <form onSubmit={onSubmit} noValidate>
        <div className="form-section" role="group" aria-labelledby="section-activity-title">
          <div className="form-section-head">
            <div className="form-section-title">
              <span className="form-section-num" aria-hidden="true">02</span>
              <h3 id="section-activity-title">Income &amp; credit activity</h3>
            </div>
            <span>Required for risk indicator &amp; budget analysis</span>
          </div>
          <div className="form-grid">
            <WholeNumberField
              name="monthlyIncome"
              label="Monthly income (₹)"
              hint="Take-home income · whole rupees only"
              value={values.monthlyIncome}
              error={errors.monthlyIncome}
              placeholder="e.g. 60000"
              onChange={onChange}
            />
            {activityFields.map(([name, label, hint]) => (
              <WholeNumberField
                key={name}
                name={name}
                label={label}
                hint={hint}
                value={values[name]}
                error={errors[name]}
                onChange={onChange}
              />
            ))}
          </div>
        </div>

        <div className="form-section" role="group" aria-labelledby="section-budget-title">
          <div className="form-section-head">
            <div className="form-section-title">
              <span className="form-section-num" aria-hidden="true">03</span>
              <h3 id="section-budget-title">Monthly budget &amp; goal</h3>
            </div>
            <span>Optional — whole rupees only, leave blank to skip</span>
          </div>
          <div className="form-grid">
            {optionalNumberFields.map(([name, label, hint]) => (
              <WholeNumberField
                key={name}
                name={name}
                label={label}
                hint={hint}
                value={values[name]}
                error={errors[name]}
                onChange={onChange}
              />
            ))}
            <div className="field field-wide">
              <label htmlFor="financialGoal">Financial goal (optional)</label>
              <span className="field-hint" id="financialGoal-hint">For example, “Bring utilization under 30% in 3 months”</span>
              <input
                id="financialGoal"
                name="financialGoal"
                type="text"
                maxLength={120}
                value={values.financialGoal}
                onChange={onChange}
                placeholder="Write a short target for your next few months"
                aria-describedby={`financialGoal-hint${errors.financialGoal ? ' financialGoal-error' : ''}`}
                aria-invalid={Boolean(errors.financialGoal)}
              />
              {errors.financialGoal && <span className="field-error" id="financialGoal-error">{errors.financialGoal}</span>}
            </div>
          </div>
        </div>

        <div className="form-footer">
          <p>Your information is used only to power this dashboard, simulators, and personalized coaching.</p>
          <button className="primary-button" type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Saving profile…' : 'Save credit profile'}
          </button>
        </div>
      </form>
    </section>
  )
}
