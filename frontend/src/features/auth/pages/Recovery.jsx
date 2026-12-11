import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Field, Icon, Input, PasswordInput, rules, schema, useForm, useToast } from '../../../components/ui'
import { HOME, SIGN_IN } from '../../../config/routes'
import { attempt, useData } from '../../../data/store'
import { useI18n } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'
import { AuthLayout } from '../AuthLayout'
import { CodeField, ResendCode, VerifyEmailStep } from '../components/EmailCode'

function StatusIcon({ name, tone = 'success' }) {
  return (
    <span className="empty__icon" style={{ background: `var(--color-${tone}-soft)`, color: `var(--color-${tone})`, width: 56, height: 56, marginBottom: 20 }}>
      <Icon name={name} size={26} />
    </span>
  )
}

/** Forgot password: email → 6-digit code + new password, on two short screens. */
export function ForgotPassword() {
  const [params] = useSearchParams()
  const type = params.get('type') === 'customer' ? 'customer' : 'business'
  const { actions } = useData()
  const { t } = useI18n()
  const [sentTo, setSentTo] = useState(null)
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)
  const form = useForm({ email: '' }, schema({ email: rules.email }))
  const submit = form.handleSubmit(async ({ email }) => {
    setLoading(true)
    // The API answers the same way whether or not the account exists.
    const ok = await attempt(() => actions.requestPasswordReset(email), { setErrors: form.setErrors })
    setLoading(false)
    if (ok) setSentTo(email.trim().toLowerCase())
  })
  return (
    <AuthLayout variant={type}>
      {done ? (
        <>
          <StatusIcon name="check" />
          <h1 className="auth__title">{t('auth.reset.doneTitle')}</h1>
          <p className="auth__subtitle">{t('auth.reset.doneBody')}</p>
          <Link className="btn btn--primary btn--lg btn--block" style={{ marginTop: 28 }} to={SIGN_IN[type]}>
            {t('auth.reset.signIn')}
          </Link>
        </>
      ) : sentTo ? (
        <ResetWithCode email={sentTo} onDone={() => setDone(true)} onBack={() => setSentTo(null)} />
      ) : (
        <>
          <h1 className="auth__title">{t('auth.forgot.title')}</h1>
          <p className="auth__subtitle">{t('auth.forgot.subtitle')}</p>
          <form className="stack" style={{ '--gap': '18px', marginTop: 32 }} onSubmit={submit} noValidate>
            {form.errors.detail && <Alert tone="danger">{form.errors.detail}</Alert>}
            <Field label={t('auth.fields.email')} required error={form.errors.email}>
              <Input type="email" autoComplete="email" {...form.bind('email')} />
            </Field>
            <Button type="submit" size="lg" block loading={loading}>
              {t('auth.forgot.submit')}
            </Button>
          </form>
        </>
      )}
      {!done && (
        <p className="text-sm" style={{ marginTop: 24, textAlign: 'center' }}>
          <Link to={SIGN_IN[type]} className="row" style={{ '--gap': '6px', justifyContent: 'center', color: 'var(--color-primary)' }}>
            <Icon name="arrowLeft" size={16} /> {t('auth.backToSignIn')}
          </Link>
        </p>
      )}
    </AuthLayout>
  )
}

/** Second step of "forgot password": the emailed code and the new password together. */
function ResetWithCode({ email, onDone, onBack }) {
  const { actions } = useData()
  const { t } = useI18n()
  const [saving, setSaving] = useState(false)
  const form = useForm(
    { code: '', password: '', confirm: '' },
    schema({ code: (v) => (String(v).length !== 6 ? t('auth.code.incomplete') : ''), password: rules.password, confirm: rules.matches('password') }),
  )
  const score = strength(form.values.password)
  const submit = form.handleSubmit(async ({ code, password, confirm }) => {
    setSaving(true)
    const ok = await attempt(() => actions.confirmPasswordReset({ email, code, new_password: password, new_password_confirm: confirm }), {
      setErrors: (e) => form.setErrors({ code: e.code, password: e.new_password, confirm: e.new_password_confirm, detail: e.detail }),
    })
    setSaving(false)
    if (ok) onDone()
  })
  const resend = async () => Boolean(await attempt(() => actions.requestPasswordReset(email), { setErrors: (e) => form.setErrors({ detail: e.detail ?? Object.values(e)[0] }) }))
  return (
    <>
      <StatusIcon name="mail" tone="info" />
      <h1 className="auth__title">{t('auth.forgot.sentTitle')}</h1>
      <p className="auth__subtitle">{rich(t('auth.forgot.codeBody', { email }), { b: (text) => <strong key="b">{text}</strong> })}</p>
      <form className="stack" style={{ '--gap': '18px', marginTop: 28 }} onSubmit={submit} noValidate>
        {form.errors.detail && <Alert tone="danger">{form.errors.detail}</Alert>}
        <CodeField value={form.values.code} onChange={(v) => form.set('code', v)} error={form.errors.code} />
        <div>
          <Field label={t('auth.fields.newPassword')} required error={form.errors.password} hint={t('auth.fields.passwordHint')}>
            <PasswordInput autoComplete="new-password" {...form.bind('password')} />
          </Field>
          <p className="field__hint" style={{ marginTop: 6 }}>
            {t('auth.reset.strength', { level: t(`auth.reset.levels.${score}`) })}
          </p>
        </div>
        <Field label={t('auth.fields.confirmPassword')} required error={form.errors.confirm}>
          <PasswordInput autoComplete="new-password" {...form.bind('confirm')} />
        </Field>
        <Button type="submit" size="lg" block loading={saving}>
          {t('auth.reset.submit')}
        </Button>
        <div className="row row--between" style={{ flexWrap: 'wrap' }}>
          <Button type="button" variant="ghost" onClick={onBack}>
            {t('auth.forgot.differentEmail')}
          </Button>
          <ResendCode onResend={resend} />
        </div>
      </form>
    </>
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
  const toast = useToast()
  const { actions } = useData()
  const { t } = useI18n()
  const [done, setDone] = useState(false)
  const type = params.get('type') === 'customer' ? 'customer' : 'business'
  const uid = params.get('uid')
  const token = params.get('token')
  const [saving, setSaving] = useState(false)
  const form = useForm(
    { password: '', confirm: '' },
    schema({ password: rules.password, confirm: rules.matches('password') }),
  )
  const score = strength(form.values.password)
  const submit = form.handleSubmit(async ({ password, confirm }) => {
    setSaving(true)
    const ok = await attempt(() => actions.confirmPasswordReset({ uid, token, new_password: password, new_password_confirm: confirm }), {
      // A bad or used link comes back as a token error; weak passwords on new_password.
      setErrors: (e) => form.setErrors({ password: e.new_password, confirm: e.new_password_confirm, detail: e.token ?? e.uid ?? e.detail }),
    })
    setSaving(false)
    if (!ok) return
    toast.success(t('auth.reset.doneTitle'), t('auth.reset.doneToast'))
    setDone(true)
  })
  if (done) {
    // One account works on both sites, so offer both sign-in doors.
    return (
      <AuthLayout variant={type}>
        <StatusIcon name="check" />
        <h1 className="auth__title">{t('auth.reset.doneTitle')}</h1>
        <p className="auth__subtitle">{t('auth.reset.doneBody')}</p>
        <div className="stack" style={{ marginTop: 28 }}>
          <Link className="btn btn--primary btn--lg btn--block" to={SIGN_IN.customer}>
            {t('auth.reset.guestSignIn')}
          </Link>
          <Link className="btn btn--secondary btn--lg btn--block" to={SIGN_IN.business}>
            {t('site.teamSignIn')}
          </Link>
        </div>
      </AuthLayout>
    )
  }
  if (!token || !uid) {
    return (
      <AuthLayout variant={type}>
        <StatusIcon name="alert" tone="danger" />
        <h1 className="auth__title">{t('auth.reset.expiredTitle')}</h1>
        <p className="auth__subtitle">{t('auth.reset.expiredBody')}</p>
        <Link className="btn btn--primary btn--lg btn--block" style={{ marginTop: 28 }} to={`/forgot-password?type=${type}`}>
          {t('auth.reset.newLink')}
        </Link>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout variant={type}>
      <h1 className="auth__title">{t('auth.reset.title')}</h1>
      <p className="auth__subtitle">{t('auth.reset.subtitle')}</p>
      <form className="stack" style={{ '--gap': '18px', marginTop: 32 }} onSubmit={submit} noValidate>
        {form.errors.detail && (
          <Alert tone="danger" title={t('auth.linkUnusable')}>
            {form.errors.detail} <Link to={`/forgot-password?type=${type}`}>{t('auth.reset.newLink')}</Link>
          </Alert>
        )}
        <Field label={t('auth.fields.newPassword')} required error={form.errors.password}>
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
            {t('auth.reset.strength', { level: t(`auth.reset.levels.${score}`) })}
          </p>
        </div>
        <Field label={t('auth.fields.confirmPassword')} required error={form.errors.confirm}>
          <PasswordInput autoComplete="new-password" {...form.bind('confirm')} />
        </Field>
        <Button type="submit" size="lg" block loading={saving}>
          {t('auth.reset.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}

/**
 * /verify-email: enter the emailed code (signed in, or ?email=…), or open an older
 * confirmation link (/verify-email?uid=…&token=…).
 */
export function VerifyEmail() {
  const [params] = useSearchParams()
  const uid = params.get('uid')
  const token = params.get('token')
  if (uid && token) return <VerifyEmailLink uid={uid} token={token} />
  return <VerifyEmailCode email={params.get('email')} />
}

function VerifyEmailCode({ email: fromLink }) {
  const { user, session } = useData()
  const navigate = useNavigate()
  const email = user?.email ?? fromLink
  const experience = session?.experience ?? 'customer'
  if (!email) return <Navigate to="/sign-in" replace />
  if (user?.email_verified) return <Navigate to={HOME[experience]} replace />
  return (
    <AuthLayout variant={experience === 'admin' ? 'business' : experience}>
      <VerifyEmailStep email={email} experience={experience} onVerified={() => navigate(HOME[experience], { replace: true })} />
    </AuthLayout>
  )
}

function VerifyEmailLink({ uid, token }) {
  const { actions, session } = useData()
  const { t } = useI18n()
  const [state, setState] = useState('checking')
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!uid || !token) return undefined
    let cancelled = false
    actions
      .confirmEmailVerification(uid, token)
      .then(() => !cancelled && setState('verified'))
      .catch((err) => {
        if (cancelled) return
        setMessage(err.fields?.token ?? err.message)
        setState('invalid')
      })
    return () => {
      cancelled = true
    }
  }, [uid, token]) // eslint-disable-line react-hooks/exhaustive-deps
  const home = session ? HOME[session.experience] : '/'
  return (
    <AuthLayout variant="customer">
      {state === 'checking' && <p className="auth__subtitle">{t('auth.verify.checking')}</p>}
      {state === 'verified' && (
        <>
          <StatusIcon name="check" />
          <h1 className="auth__title">{t('auth.verify.doneTitle')}</h1>
          <p className="auth__subtitle">{t('auth.verify.doneBody')}</p>
          <Link className="btn btn--primary btn--lg btn--block" style={{ marginTop: 28 }} to={home}>
            {t('auth.continue')}
          </Link>
        </>
      )}
      {state === 'invalid' && (
        <>
          <StatusIcon name="alert" tone="danger" />
          <h1 className="auth__title">{t('auth.linkUnusable')}</h1>
          <p className="auth__subtitle">
            {message || t('auth.verify.invalid')} {t('auth.verify.howToRetry')}
          </p>
          <Link className="btn btn--primary btn--lg btn--block" style={{ marginTop: 28 }} to={home}>
            {t('auth.verify.backHome')}
          </Link>
        </>
      )}
    </AuthLayout>
  )
}
