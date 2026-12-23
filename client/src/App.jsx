import { useEffect, useState } from 'react'
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, BarChart3, Bot, BriefcaseBusiness, Gauge, LayoutDashboard, LogOut, ShieldCheck } from 'lucide-react'
import { createProfile, getCurrentUser, getProfile, login, logout, register } from './api/profile'
import AuthScreen from './components/AuthScreen'
import CreditCoach from './components/CreditCoach'
import CreditProfileForm from './components/CreditProfileForm'
import CreditUtilizationSimulator from './components/CreditUtilizationSimulator'
import ProfileDashboard from './components/ProfileDashboard'
import RecoveryPlan from './components/RecoveryPlan'
import './App.css'

const emptyForm = { monthlyIncome: '', totalCreditLimit: '', outstandingBalance: '', missedPaymentsLast12Months: '', activeCreditAccounts: '', recentCreditApplications: '' }
const navItems = [
  { label: 'Dashboard', path: '/dashboard', Icon: LayoutDashboard },
  { label: 'Profile', path: '/profile', Icon: BriefcaseBusiness },
  { label: 'Simulator', path: '/simulator', Icon: Gauge },
  { label: 'Plan', path: '/plan', Icon: BarChart3 },
  { label: 'Coach', path: '/coach', Icon: Bot },
]
const errorMessage = (error, fallback) => error.response?.data?.error || error.message || fallback

function ProtectedLayout({ user, onLogout }) {
  const location = useLocation()
  const [logoutBusy, setLogoutBusy] = useState(false)
  const handleLogout = async () => { setLogoutBusy(true); await onLogout(); setLogoutBusy(false) }
  return <div className="app-shell">
    <aside className="sidebar" aria-label="Primary navigation">
      <div className="brand"><span className="brand-mark"><ShieldCheck aria-hidden="true" /></span><span>Credit<span>Wise</span></span></div>
      <nav>{navItems.map(({ label, path, Icon }) => <NavLink end to={path} key={path} className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}><Icon aria-hidden="true" />{label}</NavLink>)}</nav>
      <div className="sidebar-help"><ShieldCheck aria-hidden="true" /><p>Clear credit guidance. No score guarantees.</p></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div><p className="eyebrow">Credit health workspace</p><h1>{navItems.find((item) => item.path === location.pathname)?.label || 'CreditWise'}</h1></div><div className="topbar-actions"><span className="account-email">{user.email}</span><button className="logout-button" type="button" onClick={handleLogout} disabled={logoutBusy}><LogOut aria-hidden="true" />{logoutBusy ? 'Logging out…' : 'Log out'}</button></div></header>
      <div className="page-content"><Outlet /></div>
    </main>
    <nav className="mobile-nav" aria-label="Mobile navigation">{navItems.map(({ label, path, Icon }) => <NavLink end to={path} key={path} className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}><Icon aria-hidden="true" /><span>{label}</span></NavLink>)}</nav>
  </div>
}

function DashboardPage({ profileData, status, error, onRetry }) {
  if (status === 'loading') return <section className="state-card" aria-live="polite"><span className="spinner" />Loading your credit profile…</section>
  if (status === 'error') return <section className="state-card error-state" role="alert"><AlertTriangle aria-hidden="true" /><h2>Profile unavailable</h2><p>{error || 'We could not load your credit profile.'}</p><button className="primary-button" onClick={onRetry}>Retry</button></section>
  if (!profileData) return <section className="welcome-card"><div><p className="eyebrow">Start here</p><h2>Your financial picture, made clear.</h2><p>Add your credit details to see your utilization, risk signals and practical next steps.</p><NavLink className="primary-button" to="/profile">Add your credit profile</NavLink></div></section>
  return <ProfileDashboard data={profileData} />
}

function AppRoutes({ user, onLogout, profileData, status, error, onRetry, formValues, fieldErrors, isSubmitting, onChange, onSubmit }) {
  return <Routes>
    <Route element={<ProtectedLayout user={user} onLogout={onLogout} />}>
      <Route index element={<Navigate to="/dashboard" replace />} />
      <Route path="dashboard" element={<DashboardPage profileData={profileData} status={status} error={error} onRetry={onRetry} />} />
      <Route path="profile" element={<CreditProfileForm values={formValues} errors={fieldErrors} isSubmitting={isSubmitting} onChange={onChange} onSubmit={onSubmit} />} />
      <Route path="simulator" element={<CreditUtilizationSimulator profile={profileData?.profile} />} />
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
  const [fieldErrors, setFieldErrors] = useState({})
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const navigate = useNavigate()

  const loadProfile = async () => {
    if (!user) return
    setStatus('loading'); setError('')
    try {
      const { data } = await getProfile()
      setProfileData(data)
      setFormValues(Object.fromEntries(Object.entries(data.profile).filter(([key]) => key in emptyForm).map(([key, value]) => [key, String(value)])))
      setStatus('ready')
    } catch (requestError) {
      if (requestError.response?.status === 404) { setProfileData(null); setStatus('empty'); return }
      if (requestError.response?.status === 401) { setUser(null); return }
      setError(errorMessage(requestError, 'We could not load your credit profile.')); setStatus('error')
    }
  }

  useEffect(() => { document.title = 'CreditWise' }, [])
  useEffect(() => { getCurrentUser().then(({ data }) => setUser(data.user)).catch(() => setUser(null)).finally(() => setAuthLoading(false)) }, [])
  useEffect(() => { if (user) loadProfile(); else { setProfileData(null); setStatus('empty') } }, [user])

  const authenticate = async (mode, values) => {
    setAuthSubmitting(true); setAuthError('')
    try { const request = mode === 'login' ? login : register; const { data } = await request(mode === 'login' ? { email: values.email, password: values.password } : values); setUser(data.user) }
    catch (requestError) { setAuthError(errorMessage(requestError, 'We could not authenticate your account.')) }
    finally { setAuthSubmitting(false) }
  }
  const signOut = async () => { try { await logout() } finally { setUser(null); setProfileData(null); setFormValues(emptyForm); setStatus('empty'); setError(''); navigate('/dashboard') } }
  const handleChange = ({ target: { name, value } }) => { setFormValues((current) => ({ ...current, [name]: value })); setFieldErrors((current) => ({ ...current, [name]: undefined })) }
  const handleSubmit = async (event) => {
    event.preventDefault()
    const missing = Object.fromEntries(Object.entries(formValues).filter(([, value]) => value === '').map(([key]) => [key, 'This field is required.']))
    if (Object.keys(missing).length) { setFieldErrors(missing); return }
    setIsSubmitting(true); setError('')
    try { const payload = Object.fromEntries(Object.entries(formValues).map(([key, value]) => [key, Number(value)])); const { data } = await createProfile(payload); setProfileData(data); setStatus('ready'); setFieldErrors({}); navigate('/dashboard') }
    catch (requestError) {
      if (requestError.response?.status === 401) { setUser(null); return }
      const details = requestError.response?.data?.details
      if (Array.isArray(details)) setFieldErrors(Object.fromEntries(details.map(({ field, message }) => [field, message])))
      setError(errorMessage(requestError, 'We could not save your credit profile.'))
    } finally { setIsSubmitting(false) }
  }

  if (authLoading) return <main className="auth-shell"><span className="spinner" />Checking your session…</main>
  if (!user) return <AuthScreen onSubmit={authenticate} isSubmitting={authSubmitting} error={authError} />
  return <AppRoutes user={user} onLogout={signOut} profileData={profileData} status={status} error={error} onRetry={loadProfile} formValues={formValues} fieldErrors={fieldErrors} isSubmitting={isSubmitting} onChange={handleChange} onSubmit={handleSubmit} />
}

export default function App() { return <BrowserRouter><AppContent /></BrowserRouter> }
