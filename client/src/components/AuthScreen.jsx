import { useState } from 'react'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { requestPasswordReset, resetPassword } from '../api/profile'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function PasswordField({ label, name, value, onChange, show, onToggle, autoComplete, minLength = 8 }) {
  return <label className="auth-field">
    {label}
    <span className="password-input-wrap">
      <input name={name} type={show ? 'text' : 'password'} value={value} onChange={onChange} minLength={minLength} autoComplete={autoComplete} required />
      <button className="password-toggle" type="button" onClick={onToggle} aria-label={`${show ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-pressed={show}>{show ? <EyeOff /> : <Eye />}</button>
    </span>
  </label>
}

export default function AuthScreen({ onSubmit, isSubmitting, error }) {
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.search).get('token') || '')
  const [mode, setMode] = useState(() => new URLSearchParams(window.location.search).has('token') ? 'reset' : 'login')
  const [values, setValues] = useState({ name: '', email: '', password: '', confirmPassword: '' })
  const [visible, setVisible] = useState({ password: false, confirmPassword: false })
  const [localError, setLocalError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [devResetToken, setDevResetToken] = useState('')

  const change = (event) => {
    setValues((current) => ({ ...current, [event.target.name]: event.target.value }))
    setLocalError(''); setMessage('')
  }
  const toggle = (field) => setVisible((current) => ({ ...current, [field]: !current[field] }))
  const switchMode = (next) => {
    setMode(next); setLocalError(''); setMessage(''); setDevResetToken('')
    if (next !== 'reset') { setResetToken(''); window.history.replaceState({}, '', window.location.pathname) }
  }

  const submit = async (event) => {
    event.preventDefault(); setLocalError(''); setMessage('')
    if (mode === 'login' || mode === 'register') {
      if (mode === 'register' && values.password !== values.confirmPassword) return setLocalError('Passwords do not match.')
      await onSubmit(mode, values)
      return
    }
    if (mode === 'forgot') {
      if (!emailPattern.test(values.email.trim())) return setLocalError('Enter a valid email address.')
      setBusy(true)
      try {
        const { data } = await requestPasswordReset(values.email.trim())
        setMessage(data.message || 'If an account matches that email, reset instructions are available.')
        if (data.developmentResetToken) setDevResetToken(data.developmentResetToken)
      } catch (requestError) { setLocalError(requestError.response?.data?.error || 'Unable to request a password reset.') }
      finally { setBusy(false) }
      return
    }
    if (!resetToken || resetToken.length !== 64) return setLocalError('This reset link is invalid or incomplete.')
    if (values.password !== values.confirmPassword) return setLocalError('Passwords do not match.')
    setBusy(true)
    try {
      const { data } = await resetPassword(resetToken, values.password)
      setMessage(data.message || 'Password reset successfully. Please log in.')
      setValues((current) => ({ ...current, password: '', confirmPassword: '' }))
      setResetToken(''); window.history.replaceState({}, '', window.location.pathname)
      setMode('login')
    } catch (requestError) { setLocalError(requestError.response?.data?.error || 'Unable to reset password.') }
    finally { setBusy(false) }
  }

  const heading = mode === 'register' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : mode === 'reset' ? 'Choose a new password' : 'Welcome back'
  const copy = mode === 'register' ? 'Build a clearer picture of your credit health.' : mode === 'forgot' ? 'Enter your account email to request a password reset.' : mode === 'reset' ? 'Choose a strong password you have not used before.' : 'Sign in to continue to your credit health dashboard.'
  const submitting = isSubmitting || busy

  return <main className="auth-shell"><section className="auth-card" aria-labelledby="auth-heading">
    <div className="auth-brand"><span><ShieldCheck /></span><span>Credit<span>Wise</span></span></div>
    <h1 id="auth-heading">{heading}</h1><p className="auth-copy">{copy}</p>
    {(mode === 'login' || mode === 'register') && <div className="auth-tabs" role="tablist" aria-label="Authentication"><button type="button" role="tab" aria-selected={mode === 'login'} onClick={() => switchMode('login')}>Log in</button><button type="button" role="tab" aria-selected={mode === 'register'} onClick={() => switchMode('register')}>Create account</button></div>}
    {(error || localError) && <div className="auth-error" role="alert">{localError || error}</div>}
    {message && <div className="auth-success" role="status">{message}</div>}
    <form onSubmit={submit}>
      {mode === 'register' && <label className="auth-field">Full name<input name="name" value={values.name} onChange={change} minLength={2} maxLength={80} autoComplete="name" required /></label>}
      {mode !== 'reset' && <label className="auth-field">Email address<input name="email" type="email" value={values.email} onChange={change} autoComplete="email" required /></label>}
      {(mode === 'login' || mode === 'register' || mode === 'reset') && <PasswordField label={mode === 'reset' ? 'New password' : 'Password'} name="password" value={values.password} onChange={change} show={visible.password} onToggle={() => toggle('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />}
      {(mode === 'register' || mode === 'reset') && <PasswordField label="Confirm password" name="confirmPassword" value={values.confirmPassword} onChange={change} show={visible.confirmPassword} onToggle={() => toggle('confirmPassword')} autoComplete="new-password" />}
      {mode === 'login' && <button className="auth-text-link forgot-link" type="button" onClick={() => switchMode('forgot')}>Forgot password?</button>}
      <button className="primary-button auth-submit" type="submit" disabled={submitting}>{submitting ? 'Please wait…' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Send reset request' : mode === 'reset' ? 'Update password' : 'Log in'}</button>
    </form>
    {devResetToken && <div className="dev-reset-box"><strong>Preview reset token</strong><p>Email delivery is not configured here, so no email was sent. Click below to reset your password now:</p><code>{devResetToken}</code><button type="button" className="auth-text-link" onClick={() => { setResetToken(devResetToken); setMode('reset'); setMessage(''); setDevResetToken('') }}>Continue to reset password</button></div>}
    {mode === 'forgot' && <button className="auth-text-link auth-back-link" type="button" onClick={() => switchMode('login')}>Back to log in</button>}
    {mode === 'reset' && <button className="auth-text-link auth-back-link" type="button" onClick={() => switchMode('login')}>Back to log in</button>}
    <p className="auth-note">Your credit profile is private to your account. CreditWise provides guidance, not an official bureau score.</p>
  </section></main>
}
