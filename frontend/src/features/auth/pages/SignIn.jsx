import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Alert, Button, Checkbox, Field, Input, PasswordInput, rules, schema, useForm } from '../../../components/ui'
import { HOME } from '../../../config/routes'
import { attempt, useData } from '../../../data/store'
import { AuthLayout } from '../AuthLayout'

const COPY = {
  business: {
    title: 'Restaurant team sign-in',
    subtitle: 'For owners, managers and staff. You will see the tools your role allows.',
    footer: (
      <>
        New to RMS? <Link to="/business/register" className="strong" style={{ color: 'var(--color-primary)' }}>Create an account</Link> to open a restaurant or join your team.
      </>
    ),
    switch: { to: '/sign-in', label: 'Looking to book a table? Sign in as a guest' },
  },
  customer: {
    title: 'Sign in',
    subtitle: 'Book tables, order ahead and track your orders.',
    footer: (
      <>
        New here? <Link to="/register" className="strong" style={{ color: 'var(--color-primary)' }}>Create an account</Link>
      </>
    ),
    switch: { to: '/business/sign-in', label: 'Work at a restaurant? Team sign-in' },
  },
  admin: {
    title: 'Administrator sign-in',
    subtitle: 'Restricted access for RMS platform staff.',
    footer: null,
    switch: null,
  },
}

export function SignIn({ experience }) {
  const { actions, sessionNotice } = useData()
  const navigate = useNavigate()
  const location = useLocation()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const copy = COPY[experience]
  // Accounts with two-step verification are asked for an authenticator code after the password.
  const [needsCode, setNeedsCode] = useState(false)
  const form = useForm({ email: '', password: '', remember: true, otp: '' }, schema({ email: rules.email, password: rules.required('Password') }))

  const submit = form.handleSubmit(async (values) => {
    setError('')
    setLoading(true)
    const user = await attempt(() => actions.login(values.email, values.password, experience, values.remember, values.otp.trim()), {
      setErrors: (e) => {
        if (e.otp) {
          setNeedsCode(true)
          if (values.otp) form.setErrors({ otp: e.otp })
          return
        }
        setError(e.detail ?? Object.values(e)[0])
      },
    })
    setLoading(false)
    if (user) navigate(location.state?.from ?? HOME[experience], { replace: true })
  })

  return (
    <AuthLayout variant={experience}>
      <h1 className="auth__title">{copy.title}</h1>
      <p className="auth__subtitle">{copy.subtitle}</p>
      <form className="stack" style={{ '--gap': '18px', marginTop: 32 }} onSubmit={submit} noValidate>
        {!error && sessionNotice && experience !== 'admin' && <Alert tone="warning" title="Signed out">{sessionNotice}</Alert>}
        {error && <Alert tone="danger" title="Sign-in failed">{error}</Alert>}
        <Field label="Email" required error={form.errors.email}>
          <Input type="email" autoComplete="email" {...form.bind('email')} />
        </Field>
        <Field
          label="Password"
          required
          error={form.errors.password}
          labelAction={
            experience !== 'admin' && (
              <Link to={`/forgot-password?type=${experience}`} className="text-sm" style={{ color: 'var(--color-primary)' }}>
                Forgot password?
              </Link>
            )
          }
        >
          <PasswordInput {...form.bind('password')} />
        </Field>
        {needsCode && (
          <Field label="Authenticator code" required error={form.errors.otp} hint="Two-step verification is on. Enter the 6-digit code from your authenticator app.">
            <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus {...form.bind('otp')} />
          </Field>
        )}
        <Checkbox label="Keep me signed in on this device" {...form.bind('remember')} checked={form.values.remember} />
        <Button type="submit" size="lg" block loading={loading} variant={experience === 'admin' ? 'ink' : 'primary'}>
          {loading ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>

      {copy.footer && <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>{copy.footer}</p>}
      {copy.switch && (
        <>
          <div className="auth__divider" style={{ margin: '20px 0' }}>
            or
          </div>
          <Link to={copy.switch.to} className="btn btn--secondary btn--block">
            {copy.switch.label}
          </Link>
        </>
      )}
      {experience === 'admin' && (
        <p className="text-xs text-subtle" style={{ marginTop: 24 }}>
          Administrator accounts are issued internally. There is no public registration. Sign-in attempts are recorded in the platform audit log.
        </p>
      )}
    </AuthLayout>
  )
}
