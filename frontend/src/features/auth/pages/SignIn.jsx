import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Alert, Button, Checkbox, Field, Input, PasswordInput, rules, schema, useForm } from '../../../components/ui'
import { HOME } from '../../../config/routes'
import { attempt, useData } from '../../../data/store'
import { useI18n } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'
import { AuthLayout } from '../AuthLayout'
import { GoogleSignIn } from '../components/GoogleSignIn'
import { VerifyEmailStep } from '../components/EmailCode'

const link = (to) => (text) => (
  <Link to={to} className="strong" style={{ color: 'var(--color-primary)' }}>
    {text}
  </Link>
)

// Text lives in locales/<lang>/auth.js under auth.signIn.<experience>.
const COPY = {
  business: { footer: '/business/register', switchTo: '/sign-in' },
  customer: { footer: '/register', switchTo: '/business/sign-in' },
  admin: { footer: null, switchTo: null },
}

export function SignIn({ experience }) {
  const { actions, sessionNotice } = useData()
  const { t } = useI18n()
  const navigate = useNavigate()
  const location = useLocation()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const copy = COPY[experience]
  const k = (key) => t(`auth.signIn.${experience}.${key}`)
  // Accounts with two-step verification are asked for an authenticator code after the password.
  const [needsCode, setNeedsCode] = useState(false)
  // Set when the password is right but the email is not confirmed yet: we emailed a code.
  const [verifying, setVerifying] = useState(null)
  const form = useForm({ email: '', password: '', remember: true, otp: '' }, schema({ email: rules.email, password: rules.required(t('auth.fields.password')) }))

  const signedIn = () => navigate(location.state?.from ?? HOME[experience], { replace: true })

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
        if (e.email_unverified) return setVerifying(values.email.trim().toLowerCase())
        setError(e.detail ?? Object.values(e)[0])
      },
    })
    setLoading(false)
    if (user) signedIn()
  })

  if (verifying) {
    return (
      <AuthLayout variant={experience}>
        <VerifyEmailStep
          email={verifying}
          experience={experience}
          onBack={() => setVerifying(null)}
          onVerified={(result) => {
            if (result.signedIn) return signedIn()
            // Two-step accounts: confirmed now, sign in again with password and authenticator code.
            setVerifying(null)
            setNeedsCode(true)
          }}
        />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout variant={experience}>
      <h1 className="auth__title">{k('title')}</h1>
      <p className="auth__subtitle">{k('subtitle')}</p>
      {/* Administrators sign in with their password and authenticator code only. */}
      {experience !== 'admin' && (
        <div style={{ marginTop: 32 }}>
          <GoogleSignIn experience={experience} onSignedIn={signedIn} />
        </div>
      )}
      <form className="stack" style={{ '--gap': '18px', marginTop: experience === 'admin' ? 32 : 18 }} onSubmit={submit} noValidate>
        {!error && sessionNotice && experience !== 'admin' && <Alert tone="warning" title={t('auth.signIn.signedOut')}>{sessionNotice}</Alert>}
        {error && <Alert tone="danger" title={t('auth.signIn.failed')}>{error}</Alert>}
        <Field label={t('auth.fields.email')} required error={form.errors.email}>
          <Input type="email" autoComplete="email" {...form.bind('email')} />
        </Field>
        <Field
          label={t('auth.fields.password')}
          required
          error={form.errors.password}
          labelAction={
            experience !== 'admin' && (
              <Link to={`/forgot-password?type=${experience}`} className="text-sm" style={{ color: 'var(--color-primary)' }}>
                {t('auth.signIn.forgot')}
              </Link>
            )
          }
        >
          <PasswordInput {...form.bind('password')} />
        </Field>
        {needsCode && (
          <Field label={t('auth.fields.otp')} required error={form.errors.otp} hint={t('auth.signIn.otpHint')}>
            <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus {...form.bind('otp')} />
          </Field>
        )}
        <Checkbox label={t('auth.signIn.remember')} {...form.bind('remember')} checked={form.values.remember} />
        <Button type="submit" size="lg" block loading={loading} variant={experience === 'admin' ? 'ink' : 'primary'}>
          {loading ? t('auth.signIn.submitting') : t('auth.signIn.submit')}
        </Button>
      </form>

      {copy.footer && <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>{rich(k('footer'), { link: link(copy.footer) })}</p>}
      {copy.switchTo && (
        <>
          <div className="auth__divider" style={{ margin: '20px 0' }}>
            {t('auth.or')}
          </div>
          <Link to={copy.switchTo} className="btn btn--secondary btn--block">
            {k('switch')}
          </Link>
        </>
      )}
      {experience === 'admin' && (
        <p className="text-xs text-subtle" style={{ marginTop: 24 }}>
          {t('auth.signIn.admin.notice')}
        </p>
      )}
    </AuthLayout>
  )
}
