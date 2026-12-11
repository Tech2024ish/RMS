import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Alert, Button, Checkbox, Field, Icon, Input, PasswordInput, rules, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { AuthLayout } from '../AuthLayout'
import { GoogleSignIn } from '../components/GoogleSignIn'
import { VerifyEmailStep } from '../components/EmailCode'
import { CUISINES, cuisineLabel } from '../../shared/cuisines'
import { useI18n } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'

export function CustomerRegister() {
  const { actions } = useData()
  const { t } = useI18n()
  const navigate = useNavigate()
  // Set after sign-up while the person enters the code we emailed them.
  const [verifying, setVerifying] = useState(null)
  const form = useForm(
    { first_name: '', last_name: '', email: '', password: '', password_confirm: '', terms: false },
    schema({
      first_name: rules.required(t('auth.fields.firstName')),
      email: rules.email,
      password: rules.password,
      password_confirm: rules.matches('password'),
      terms: (v) => (!v ? t('auth.register.termsRequired') : ''),
    }),
  )
  const submit = form.handleSubmit(async ({ first_name, last_name, email, password, password_confirm }) => {
    const values = { first_name, last_name, email, password, password_confirm }
    const result = await attempt(() => actions.register({ ...values, kind: 'customer' }), { setErrors: form.setErrors })
    if (result?.verificationRequired) setVerifying(result.email)
    else if (result) navigate('/welcome', { replace: true })
  })
  if (verifying) {
    return (
      <AuthLayout variant="customer">
        <VerifyEmailStep email={verifying} experience="customer" onVerified={({ signedIn }) => navigate(signedIn ? '/welcome' : '/sign-in', { replace: true })} />
      </AuthLayout>
    )
  }
  return (
    <AuthLayout variant="customer">
      <h1 className="auth__title">{t('auth.register.title')}</h1>
      <p className="auth__subtitle">{t('auth.register.subtitle')}</p>
      <div style={{ marginTop: 32 }}>
        {/* New Google accounts go through the welcome step; returning ones straight in. */}
        <GoogleSignIn experience="customer" mode="signup" onSignedIn={({ created }) => navigate(created ? '/welcome' : '/eat', { replace: true })} />
      </div>
      <form className="form-grid form-grid--2" style={{ marginTop: 18 }} onSubmit={submit} noValidate>
        {form.errors.detail && (
          <div className="span-2">
            <Alert tone="danger" title={t('auth.register.failed')}>{form.errors.detail}</Alert>
          </div>
        )}
        <Field label={t('auth.fields.firstName')} required error={form.errors.first_name}>
          <Input autoComplete="given-name" {...form.bind('first_name')} />
        </Field>
        <Field label={t('auth.fields.lastName')}>
          <Input autoComplete="family-name" {...form.bind('last_name')} />
        </Field>
        <Field label={t('auth.fields.email')} required error={form.errors.email} className="span-2">
          <Input type="email" autoComplete="email" {...form.bind('email')} />
        </Field>
        <Field label={t('auth.fields.password')} required error={form.errors.password} hint={t('auth.fields.passwordHint')} className="span-2">
          <PasswordInput autoComplete="new-password" {...form.bind('password')} />
        </Field>
        <Field label={t('auth.fields.confirmPassword')} required error={form.errors.password_confirm} className="span-2">
          <PasswordInput autoComplete="new-password" {...form.bind('password_confirm')} />
        </Field>
        <div className="span-2">
          <Checkbox label={t('auth.register.terms')} checked={form.values.terms} onChange={(e) => form.set('terms', e.target.checked)} />
          {form.errors.terms && <p className="field__error" style={{ marginTop: 6 }}>{form.errors.terms}</p>}
        </div>
        <Button type="submit" size="lg" block className="span-2">
          {t('auth.register.submit')}
        </Button>
      </form>
      <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>
        {rich(t('auth.register.haveAccount'), {
          link: (text) => (
            <Link to="/sign-in" className="strong" style={{ color: 'var(--color-primary)' }}>
              {text}
            </Link>
          ),
        })}
      </p>
    </AuthLayout>
  )
}


/** Profile setup after customer registration. */
export function Welcome() {
  const { user, actions } = useData()
  const { t } = useI18n()
  const navigate = useNavigate()
  const toast = useToast()
  const [likes, setLikes] = useState([])
  const [phone, setPhone] = useState('')
  const [updates, setUpdates] = useState(true)
  if (!user) return <Navigate to="/register" replace />
  const toggle = (c) => setLikes((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]))
  const finish = () => {
    attempt(() => actions.updateProfile({ preferences: { cuisines: likes, updates }, phone }), { toast, success: [t('auth.welcome.done', { name: user.first_name }), t('auth.welcome.doneBody')] })
    navigate('/eat')
  }
  return (
    <AuthLayout variant="customer">
      <p className="eyebrow">{t('auth.welcome.step')}</p>
      <h1 className="auth__title" style={{ marginTop: 8 }}>{t('auth.welcome.title')}</h1>
      <p className="auth__subtitle">{t('auth.welcome.subtitle')}</p>
      <div className="choice-grid" style={{ marginTop: 24 }}>
        {CUISINES.map(([c, icon]) => (
          <button key={c} type="button" className="choice" aria-pressed={likes.includes(c)} onClick={() => toggle(c)}>
            <Icon name={icon} />
            <span className="strong text-sm">{cuisineLabel(c)}</span>
          </button>
        ))}
      </div>
      <div className="stack" style={{ marginTop: 24 }}>
        <Field label={t('auth.fields.mobile')} hint={t('auth.welcome.mobileHint')}>
          <Input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Checkbox label={t('auth.welcome.updates')} checked={updates} onChange={(e) => setUpdates(e.target.checked)} />
        <div className="row">
          <Button variant="ghost" onClick={() => navigate('/eat')}>
            {t('auth.welcome.skip')}
          </Button>
          <span className="spacer" />
          <Button size="lg" onClick={finish} trailingIcon="arrowRight">
            {t('auth.welcome.start')}
          </Button>
        </div>
      </div>
    </AuthLayout>
  )
}
