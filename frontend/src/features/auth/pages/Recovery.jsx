import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Field, Icon, Input, PasswordInput, Textarea, rules, schema, useForm, useToast } from '../../../components/ui'
import { SIGN_IN } from '../../../config/routes'
import { ApiError, BUSINESS_DEMO, request } from '../../../data/api'
import { attempt, ValidationError } from '../../../data/store'
import { AuthLayout } from '../AuthLayout'

/**
 * The API's reset email carries a `uid` and a `token` as text
 * ("Use uid=… and token=… to reset your password"), not a link.
 */
/** Team accounts live in the API; customer accounts are still demo previews. */
const usesApi = (type) => type === 'business' && !BUSINESS_DEMO

/** Server errors as ValidationErrors, so attempt() shows them on the form. */
const viaApi = (promise) =>
  promise.catch((err) => {
    throw err instanceof ApiError ? new ValidationError(err.fields, err.status) : err
  })

// The API answers the same whether or not the account exists.
const requestPasswordReset = (email) => viaApi(request('POST', '/auth/password-reset/request/', { body: { email: String(email).trim() }, auth: false }))
const confirmPasswordReset = (body) => viaApi(request('POST', '/auth/password-reset/confirm/', { body, auth: false }))

function parseResetDetails(text) {
  const uid = /uid=([A-Za-z0-9_-]+)/.exec(text)?.[1]
  const token = /token=([A-Za-z0-9_-]+)/.exec(text)?.[1]
  return uid && token ? { uid, token } : null
}

function StatusIcon({ name, tone = 'success' }) {
  return (
    <span className="empty__icon" style={{ background: `var(--color-${tone}-soft)`, color: `var(--color-${tone})`, width: 56, height: 56, marginBottom: 20 }}>
      <Icon name={name} size={26} />
    </span>
  )
}

export function ForgotPassword() {
  const [params] = useSearchParams()
  const type = params.get('type') === 'customer' ? 'customer' : 'business'
  const live = usesApi(type)
  const [sentTo, setSentTo] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const form = useForm({ email: '' }, schema({ email: rules.email }))
  const submit = form.handleSubmit(async ({ email }) => {
    if (loading) return
    setLoading(true)
    setError('')
    // The API answers the same whether or not the account exists.
    const ok = live
      ? await attempt(() => requestPasswordReset(email), { setErrors: (e) => setError(e.detail ?? e.email ?? '') })
      : await new Promise((resolve) => setTimeout(() => resolve(true), 500))
    setLoading(false)
    if (ok) setSentTo(email)
  })
  return (
    <AuthLayout variant={type}>
      {sentTo ? (
        <>
          <StatusIcon name="mail" tone="info" />
          <h1 className="auth__title">Check your email</h1>
          <p className="auth__subtitle">
            {live ? (
              <>If an account exists for <strong>{sentTo}</strong>, we have emailed the details you need to reset your password.</>
            ) : (
              <>If an account exists for <strong>{sentTo}</strong>, we have sent a link to reset your password. It expires in 1 hour.</>
            )}
          </p>
          <div className="stack" style={{ marginTop: 28 }}>
            <Link className="btn btn--primary btn--lg btn--block" to={live ? `/reset-password?type=${type}` : `/reset-password?token=demo-token&type=${type}`}>
              {live ? 'I have the reset details' : 'Open reset link (demo)'}
            </Link>
            <Button variant="ghost" onClick={() => setSentTo(null)}>
              Use a different email
            </Button>
          </div>
        </>
      ) : (
        <>
          <h1 className="auth__title">Reset your password</h1>
          <p className="auth__subtitle">Enter the email you sign in with and we will send you a reset link.</p>
          <form className="stack" style={{ '--gap': '18px', marginTop: 32 }} onSubmit={submit} noValidate>
            {error && <Alert tone="danger">{error}</Alert>}
            <Field label="Email" required error={form.errors.email}>
              <Input type="email" autoComplete="email" {...form.bind('email')} />
            </Field>
            <Button type="submit" size="lg" block loading={loading}>
              Send reset link
            </Button>
          </form>
        </>
      )}
      <p className="text-sm" style={{ marginTop: 24, textAlign: 'center' }}>
        <Link to={SIGN_IN[type]} className="row" style={{ '--gap': '6px', justifyContent: 'center', color: 'var(--color-primary)' }}>
          <Icon name="arrowLeft" size={16} /> Back to sign in
        </Link>
      </p>
    </AuthLayout>
  )
}

function strength(pw) {
  let score = 0
  if (pw.length >= 8) score++
  if (pw.length >= 12) score++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++
  return score
}

export function ResetPassword() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()
  const type = params.get('type') === 'customer' ? 'customer' : 'business'
  const live = usesApi(type)
  const token = params.get('token')
  // API: a link with ?uid=&token= works directly; otherwise the details are pasted from the email.
  const linked = params.get('uid') && token ? { uid: params.get('uid'), token } : null
  const [saving, setSaving] = useState(false)
  const form = useForm(
    { details: '', password: '', confirm: '' },
    schema({
      details: (v) => (!live || linked || parseResetDetails(v) ? '' : 'Paste the reset details from the email, including uid= and token=.'),
      password: rules.password,
      confirm: (v, all) => (v !== all.password ? 'Passwords do not match.' : ''),
    }),
  )
  const score = strength(form.values.password)
  const submit = form.handleSubmit(async (values) => {
    if (saving) return
    if (live) {
      setSaving(true)
      const reset = linked ?? parseResetDetails(values.details)
      const ok = await attempt(() => confirmPasswordReset({ ...reset, new_password: values.password }), {
        // Password rules come back as `detail`; a bad or used link as `token`.
        setErrors: (e) => form.setErrors({ password: e.new_password, details: e.token ?? e.uid, detail: e.detail }),
      })
      setSaving(false)
      if (!ok) return
    }
    toast.success('Password updated', 'Sign in with your new password.')
    navigate(SIGN_IN[type])
  })
  if (!token && !live) {
    return (
      <AuthLayout variant={type}>
        <StatusIcon name="alert" tone="danger" />
        <h1 className="auth__title">This link has expired</h1>
        <p className="auth__subtitle">Reset links work once and expire after an hour. Request a new one to continue.</p>
        <Link className="btn btn--primary btn--lg btn--block" style={{ marginTop: 28 }} to={`/forgot-password?type=${type}`}>
          Request a new link
        </Link>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout variant={type}>
      <h1 className="auth__title">Choose a new password</h1>
      <p className="auth__subtitle">You will use it to sign in from now on.</p>
      <form className="stack" style={{ '--gap': '18px', marginTop: 32 }} onSubmit={submit} noValidate>
        {form.errors.detail && <Alert tone="danger">{form.errors.detail}</Alert>}
        {live && !linked && (
          <Field label="Reset details" required error={form.errors.details} hint="Paste the line from the email that contains uid= and token=.">
            <Textarea rows={3} {...form.bind('details')} />
          </Field>
        )}
        <Field label="New password" required error={form.errors.password}>
          <PasswordInput autoComplete="new-password" {...form.bind('password')} />
        </Field>
        <div aria-live="polite">
          <div className="row" style={{ '--gap': '4px' }}>
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 4,
                  background: i < score ? ['var(--color-danger)', 'var(--color-warning)', 'var(--color-info)', 'var(--color-success)'][score - 1] : 'var(--color-line)',
                }}
              />
            ))}
          </div>
          <p className="field__hint" style={{ marginTop: 6 }}>
            Strength: {['Too short', 'Weak', 'Fair', 'Good', 'Strong'][score]}
          </p>
        </div>
        <Field label="Confirm password" required error={form.errors.confirm}>
          <PasswordInput autoComplete="new-password" {...form.bind('confirm')} />
        </Field>
        <Button type="submit" size="lg" block loading={saving}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  )
}

export function VerifyEmail() {
  const [params] = useSearchParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const next = params.get('next') ?? '/eat'
  const variant = next.startsWith('/business') || next.startsWith('/app') ? 'business' : 'customer'
  const live = usesApi(variant)
  const [code, setCode] = useState(['', '', '', '', '', ''])
  const [status, setStatus] = useState('idle')
  const [cooldown, setCooldown] = useState(30)
  const inputs = useRef([])

  useEffect(() => {
    if (cooldown <= 0) return undefined
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(t)
  }, [cooldown])

  const update = (i, v) => {
    const digits = v.replace(/\D/g, '')
    if (digits.length > 1) {
      const next = [...code]
      digits.slice(0, 6 - i).split('').forEach((d, k) => (next[i + k] = d))
      setCode(next)
      inputs.current[Math.min(5, i + digits.length)]?.focus()
      return
    }
    const next = [...code]
    next[i] = digits
    setCode(next)
    if (digits && i < 5) inputs.current[i + 1]?.focus()
  }

  const verify = (e) => {
    e.preventDefault()
    if (code.join('').length < 6) return setStatus('incomplete')
    setStatus('loading')
    setTimeout(() => setStatus('verified'), 600)
  }

  return (
    <AuthLayout variant={variant}>
      {live ? (
        <>
          <StatusIcon name="mail" tone="info" />
          <h1 className="auth__title">Email verification is not available yet</h1>
          <p className="auth__subtitle">Your account works without it. You can continue.</p>
          <Button size="lg" block style={{ marginTop: 28 }} onClick={() => navigate(next)} trailingIcon="arrowRight">
            Continue
          </Button>
        </>
      ) : status === 'verified' ? (
        <>
          <StatusIcon name="checkCircle" />
          <h1 className="auth__title">Email verified</h1>
          <p className="auth__subtitle">Thanks for confirming. Your account is ready.</p>
          <Button size="lg" block style={{ marginTop: 28 }} onClick={() => navigate(next)} trailingIcon="arrowRight">
            Continue
          </Button>
        </>
      ) : (
        <>
          <StatusIcon name="mail" tone="info" />
          <h1 className="auth__title">Verify your email</h1>
          <p className="auth__subtitle">
            We sent a 6-digit code to <strong>{state?.email ?? 'your email'}</strong>. Enter it below. In this demo, any six digits work.
          </p>
          <form onSubmit={verify} style={{ marginTop: 28 }} className="stack">
            <div className="row" style={{ '--gap': '8px' }} role="group" aria-label="Verification code">
              {code.map((d, i) => (
                <input
                  key={i}
                  ref={(el) => (inputs.current[i] = el)}
                  className="input"
                  style={{ width: 52, height: 56, textAlign: 'center', fontSize: 22, fontWeight: 600 }}
                  inputMode="numeric"
                  autoComplete={i === 0 ? 'one-time-code' : 'off'}
                  aria-label={`Digit ${i + 1}`}
                  value={d}
                  onChange={(e) => update(i, e.target.value)}
                  onKeyDown={(e) => e.key === 'Backspace' && !d && i > 0 && inputs.current[i - 1]?.focus()}
                />
              ))}
            </div>
            {status === 'incomplete' && <Alert tone="danger">Enter all six digits.</Alert>}
            <Button type="submit" size="lg" block loading={status === 'loading'}>
              Verify email
            </Button>
            <Button variant="ghost" disabled={cooldown > 0} onClick={() => setCooldown(30)}>
              {cooldown > 0 ? `Resend code in ${cooldown}s` : 'Resend code'}
            </Button>
            <Button variant="tertiary" onClick={() => navigate(next)}>
              Verify later
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  )
}
