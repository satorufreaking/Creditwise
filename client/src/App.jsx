import { useCallback, useEffect, useState } from 'react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, BarChart3, Bot, BriefcaseBusiness, CheckCircle2, Gauge, LayoutDashboard, LogOut, ShieldCheck, X } from 'lucide-react'
import { addAccount, createProfile, deleteAccount, getCurrentUser, getProfile, login, logout, register, updateAccount } from './api/profile'
import AuthScreen from './components/AuthScreen'
import CreditCoach from './components/CreditCoach'
import CreditProfileForm from './components/CreditProfileForm'
import CreditUtilizationSimulator from './components/CreditUtilizationSimulator'
import ProfileDashboard from './components/ProfileDashboard'
import RecoveryPlan from './components/RecoveryPlan'
import './App.css'

const requiredKeys = ['monthlyIncome', 'missedPaymentsLast12Months', 'recentCreditApplications']
const optionalNumberKeys = ['monthlyExpenses', 'monthlyEMIPayments', 'monthlySavings']
const emptyForm = {
  monthlyIncome: '',
  missedPaymentsLast12Months: '',
  recentCreditApplications: '',
  monthlyExpenses: '',
  monthlyEMIPayments: '',
  monthlySavings: '',
  financialGoal: '',
}
const navItems = [
  { label: 'Dashboard', path: '/dashboard', Icon: LayoutDashboard },
  { label: 'Profile', path: '/profile', Icon: BriefcaseBusiness },
  { label: 'Simulator', path: '/simulator', Icon: Gauge },
  { label: 'Plan', path: '/plan', Icon: BarChart3 },
  { label: 'Coach', path: '/coach', Icon: Bot },
]
const errorMessage = (error, fallback) => error.response?.data?.error || error.message || fallback

const makeLocalId = () => `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

const hydrateProfileForm = (data) => {
  const hydrated = { ...emptyForm }
  for (const key of Object.keys(emptyForm)) {
    const value = data.profile[key]
    if (value !== undefined && value !== null) {
      hydrated[key] = String(value)
    }
  }
  const accounts = Array.isArray(data.analysis?.accountSummary?.accounts)
    ? data.analysis.accountSummary.accounts.map((a) => ({
      _id: a._id || undefined,
      localId: a._id || makeLocalId(),
      name: a.name,
      type: a.type,
      creditLimit: a.creditLimit,
      outstandingBalance: a.outstandingBalance,
      interestRatePct: a.interestRatePct,
    }))
    : []
  return { hydrated, accounts }
}

function ProtectedLayout({ user, onLogout }) {
  const location = useLocation()
  const [logoutBusy, setLogoutBusy] = useState(false)
  const isCoachRoute = location.pathname === '/coach'
  const activeNav = navItems.find((item) => item.path === location.pathname)
  const handleLogout = async () => { setLogoutBusy(true); await onLogout(); setLogoutBusy(false) }
  return <div className={`app-shell${isCoachRoute ? ' coach-route' : ''}`}>
    <aside className="sidebar" aria-label="Primary navigation">
      <div className="brand"><span className="brand-mark"><ShieldCheck aria-hidden="true" /></span><span>Credit<span>Wise</span></span></div>
      <nav>{navItems.map(({ label, path, Icon }) => <NavLink end to={path} key={path} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Icon aria-hidden="true" />{label}</NavLink>)}</nav>
      <div className="sidebar-help"><ShieldCheck aria-hidden="true" /><p>Clear credit guidance. No score guarantees.</p></div>
    </aside>
    <main className="main-content">
      <header className="topbar">
        <div className="topbar-title-group">
          <span className="topbar-breadcrumb">CreditWise</span>
          <span className="topbar-sep" aria-hidden="true">/</span>
          <h1>{activeNav?.label || 'Workspace'}</h1>
        </div>
        <div className="topbar-actions">
          <span className="account-email" title={user.email}>{user.email}</span>
          <button className="logout-button" type="button" onClick={handleLogout} disabled={logoutBusy}><LogOut aria-hidden="true" />{logoutBusy ? 'Logging out…' : 'Log out'}</button>
        </div>
      </header>
      <div className="page-content"><Outlet /></div>
    </main>
    <nav className="mobile-nav" aria-label="Mobile navigation">{navItems.map(({ label, path, Icon }) => <NavLink end to={path} key={path} className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}><Icon aria-hidden="true" /><span>{label}</span></NavLink>)}</nav>
  </div>
}

function DashboardSkeleton() {
  return (
    <div className="dashboard-skeleton" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading your credit profile…</span>
      <div className="metric-grid four-col">
        <div className="skeleton-card" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
        <div className="skeleton-card" />
      </div>
      <div className="skeleton-panel" />
      <div className="insight-grid">
        <div className="skeleton-panel tall" />
        <div className="skeleton-panel tall" />
      </div>
    </div>
  )
}

function DashboardPage({ profileData, status, error, onRetry, saveNotice, onDismissNotice }) {
  if (status === 'loading') return <DashboardSkeleton />
  if (status === 'error') return <section className="state-card error-state" role="alert"><AlertTriangle aria-hidden="true" /><h2>Profile unavailable</h2><p>{error || 'We could not load your credit profile.'}</p><button className="primary-button" type="button" onClick={onRetry}>Retry</button></section>
  if (!profileData) return (
    <section className="welcome-card">
      <div>
        <p className="eyebrow">Start here</p>
        <h2>Your financial picture, made clear.</h2>
        <p>Add your credit cards and loans to see card utilization, total debt, budget ratios, and practical next steps.</p>
        <NavLink className="primary-button welcome-cta" to="/profile">Add your credit profile</NavLink>
      </div>
    </section>
  )
  return (
    <>
      {saveNotice && (
        <div className="success-banner" role="status">
          <CheckCircle2 aria-hidden="true" />
          <span>{saveNotice}</span>
          <button type="button" className="banner-dismiss" onClick={onDismissNotice} aria-label="Dismiss notification">
            <X aria-hidden="true" />
          </button>
        </div>
      )}
      <ProfileDashboard data={profileData} />
    </>
  )
}

function AppRoutes({
  user,
  onLogout,
  profileData,
  status,
  error,
  onRetry,
  saveNotice,
  onDismissNotice,
  formValues,
  accounts,
  fieldErrors,
  isSubmitting,
  accountBusy,
  onChange,
  onSubmit,
  onAddAccount,
  onUpdateAccount,
  onDeleteAccount,
}) {
  return <Routes>
    <Route element={<ProtectedLayout user={user} onLogout={onLogout} />}>
      <Route index element={<Navigate to="/dashboard" replace />} />
      <Route path="dashboard" element={<DashboardPage profileData={profileData} status={status} error={error} onRetry={onRetry} saveNotice={saveNotice} onDismissNotice={onDismissNotice} />} />
      <Route
        path="profile"
        element={(
          <CreditProfileForm
            profile={profileData?.profile}
            values={formValues}
            accounts={accounts}
            errors={fieldErrors}
            formError={error}
            isSubmitting={isSubmitting}
            accountBusy={accountBusy}
            onChange={onChange}
            onSubmit={onSubmit}
            onAddAccount={onAddAccount}
            onUpdateAccount={onUpdateAccount}
            onDeleteAccount={onDeleteAccount}
          />
        )}
      />
      <Route path="simulator" element={<CreditUtilizationSimulator profile={profileData?.profile} analysis={profileData?.analysis} />} />
      <Route path="plan" element={<RecoveryPlan profile={profileData?.profile} analysis={profileData?.analysis} />} />
      <Route path="coach" element={<CreditCoach profile={profileData?.profile} analysis={profileData?.analysis} />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Route>
  </Routes>
}

function AppContent() {
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authSubmitting, setAuthSubmitting] = useState(false)
  const [authError, setAuthError] = useState('')
  const [profileData, setProfileData] = useState(null)
  const [formValues, setFormValues] = useState(emptyForm)
  const [accounts, setAccounts] = useState([])
  const [fieldErrors, setFieldErrors] = useState({})
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [saveNotice, setSaveNotice] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [accountBusy, setAccountBusy] = useState(false)
  const navigate = useNavigate()

  const applyProfileResponse = useCallback((data) => {
    setProfileData(data)
    const { hydrated, accounts: nextAccounts } = hydrateProfileForm(data)
    setFormValues(hydrated)
    setAccounts(nextAccounts)
    setStatus('ready')
  }, [])

  const loadProfile = useCallback(async () => {
    if (!user) return
    setStatus('loading'); setError('')
    try {
      const { data } = await getProfile()
      applyProfileResponse(data)
    } catch (requestError) {
      if (requestError.response?.status === 404) { setProfileData(null); setAccounts([]); setStatus('empty'); return }
      if (requestError.response?.status === 401) { setUser(null); return }
      setError(errorMessage(requestError, 'We could not load your credit profile.')); setStatus('error')
    }
  }, [user, applyProfileResponse])

  useEffect(() => { document.title = 'CreditWise' }, [])
  useEffect(() => { getCurrentUser().then(({ data }) => setUser(data.user)).catch(() => setUser(null)).finally(() => setAuthLoading(false)) }, [])
  useEffect(() => {
    if (!user) return
    let cancelled = false
    getProfile()
      .then(({ data }) => {
        if (cancelled) return
        applyProfileResponse(data)
      })
      .catch((requestError) => {
        if (cancelled) return
        if (requestError.response?.status === 404) { setProfileData(null); setAccounts([]); setStatus('empty'); return }
        if (requestError.response?.status === 401) { setUser(null); return }
        setError(errorMessage(requestError, 'We could not load your credit profile.')); setStatus('error')
      })
    return () => { cancelled = true }
  }, [user, applyProfileResponse])

  const authenticate = async (mode, values) => {
    setAuthSubmitting(true); setAuthError('')
    try {
      const request = mode === 'login' ? login : register
      const payload = mode === 'login'
        ? { email: values.email, password: values.password }
        : { name: values.name, email: values.email, password: values.password }
      const { data } = await request(payload)
      setUser(data.user)
    }
    catch (requestError) {
      const detail = requestError.response?.data?.details?.[0]?.message
      setAuthError(detail || errorMessage(requestError, 'We could not authenticate your account.'))
    }
    finally { setAuthSubmitting(false) }
  }

  const signOut = async () => {
    try { await logout() }
    finally {
      setUser(null)
      setProfileData(null)
      setFormValues(emptyForm)
      setAccounts([])
      setStatus('empty')
      setError('')
      setSaveNotice('')
      navigate('/dashboard')
    }
  }

  const handleChange = ({ target: { name, value } }) => {
    setFormValues((current) => ({ ...current, [name]: value }))
    setFieldErrors((current) => ({ ...current, [name]: undefined }))
  }

  const handleAddAccount = async (payload) => {
    if (profileData?.profile?._id) {
      setAccountBusy(true)
      try {
        const { data } = await addAccount(payload)
        applyProfileResponse(data)
      } finally {
        setAccountBusy(false)
      }
      return
    }
    setAccounts((curr) => [...curr, { ...payload, localId: makeLocalId() }])
  }

  const handleUpdateAccount = async (key, payload) => {
    if (profileData?.profile?._id) {
      setAccountBusy(true)
      try {
        const { data } = await updateAccount(key, payload)
        applyProfileResponse(data)
      } finally {
        setAccountBusy(false)
      }
      return
    }
    setAccounts((curr) => curr.map((acct) => ((acct._id || acct.localId) === key ? { ...acct, ...payload } : acct)))
  }

  const handleDeleteAccount = async (key) => {
    if (profileData?.profile?._id) {
      setAccountBusy(true)
      try {
        const { data } = await deleteAccount(key)
        applyProfileResponse(data)
      } finally {
        setAccountBusy(false)
      }
      return
    }
    setAccounts((curr) => curr.filter((acct) => (acct._id || acct.localId) !== key))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = {}
    for (const key of requiredKeys) {
      if (formValues[key] === '') validationErrors[key] = 'This field is required.'
      else if (!/^\d+$/.test(String(formValues[key]).trim())) {
        validationErrors[key] = key === 'monthlyIncome'
          ? 'Enter whole rupees only (no decimals).'
          : 'Enter a whole number.'
      }
    }
    for (const key of optionalNumberKeys) {
      if (formValues[key] !== '') {
        const raw = String(formValues[key]).trim()
        if (!/^\d+$/.test(raw)) {
          validationErrors[key] = 'Enter whole rupees only (no decimals).'
        }
      }
    }
    const decimalAccount = accounts.find((acct) => {
      const bal = Number(acct.outstandingBalance)
      const hasLim = acct.creditLimit !== undefined && acct.creditLimit !== null && acct.creditLimit !== ''
      const lim = hasLim ? Number(acct.creditLimit) : null
      return (Number.isFinite(bal) && !Number.isInteger(bal)) || (lim !== null && Number.isFinite(lim) && !Number.isInteger(lim))
    })
    if (decimalAccount) {
      validationErrors.accounts = `"${decimalAccount.name}" has a saved decimal amount. Edit it to whole rupees before saving your profile.`
    }
    if (formValues.financialGoal.length > 120) {
      validationErrors.financialGoal = 'Goal must be 120 characters or fewer.'
    }
    if (Object.keys(validationErrors).length) { setFieldErrors(validationErrors); return }
    setIsSubmitting(true); setError(''); setSaveNotice('')
    try {
      const payload = {
        accounts: accounts.map((acct) => {
          const item = {
            name: acct.name,
            type: acct.type,
            outstandingBalance: Number(acct.outstandingBalance),
          }
          if (acct._id) item._id = acct._id
          if (typeof acct.creditLimit === 'number' && Number.isFinite(acct.creditLimit)) {
            item.creditLimit = acct.creditLimit
          }
          if (typeof acct.interestRatePct === 'number' && Number.isFinite(acct.interestRatePct)) {
            item.interestRatePct = acct.interestRatePct
          }
          return item
        }),
      }
      for (const key of requiredKeys) {
        payload[key] = Number(formValues[key])
      }
      for (const key of optionalNumberKeys) {
        if (formValues[key] !== '') payload[key] = Number(formValues[key])
      }
      const trimmedGoal = formValues.financialGoal.trim()
      if (trimmedGoal) payload.financialGoal = trimmedGoal
      const { data } = await createProfile(payload)
      applyProfileResponse(data)
      setFieldErrors({})
      setSaveNotice('Credit profile saved. Your dashboard and AI Coach are updated.')
      navigate('/dashboard')
    }
    catch (requestError) {
      if (requestError.response?.status === 401) { setUser(null); return }
      const details = requestError.response?.data?.details
      if (Array.isArray(details)) setFieldErrors(Object.fromEntries(details.map(({ field, message }) => [field, message])))
      setError(errorMessage(requestError, 'We could not save your credit profile.'))
    } finally { setIsSubmitting(false) }
  }

  if (authLoading) return <main className="auth-shell"><div className="auth-loading"><span className="spinner" />Checking your session…</div></main>
  if (!user) return <AuthScreen onSubmit={authenticate} isSubmitting={authSubmitting} error={authError} />
  return (
    <AppRoutes
      user={user}
      onLogout={signOut}
      profileData={profileData}
      status={status}
      error={error}
      onRetry={loadProfile}
      saveNotice={saveNotice}
      onDismissNotice={() => setSaveNotice('')}
      formValues={formValues}
      accounts={accounts}
      fieldErrors={fieldErrors}
      isSubmitting={isSubmitting}
      accountBusy={accountBusy}
      onChange={handleChange}
      onSubmit={handleSubmit}
      onAddAccount={handleAddAccount}
      onUpdateAccount={handleUpdateAccount}
      onDeleteAccount={handleDeleteAccount}
    />
  )
}

export default function App() { return <BrowserRouter><AppContent /></BrowserRouter> }
