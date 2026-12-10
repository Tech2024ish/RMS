/*
 * Account controls shared by the business Settings and the customer Profile:
 * email change, notification choices, other sessions and two-step verification.
 * Everything here is stored by the API (/auth/me/, /auth/me/preferences/,
 * /auth/sessions/revoke/, /auth/2fa/*).
 */
import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, ConfirmDialog, Field, Input, Modal, PasswordInput, rules, schema, useForm, useToast } from '../../components/ui'
import { attempt, useData } from '../../data/store'
import { useT } from '../../i18n/I18nProvider'
import { rich } from '../../i18n/rich'

/** Email shown read-only with a "Change" button: a new email needs the password and is confirmed again. */
export function EmailSetting({ hint }) {
  const { user, actions } = useData()
  const { t, k } = useT('account')
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const form = useForm({ email: '', current_password: '' }, schema({ email: rules.email, current_password: rules.required(k('currentPassword')) }))
  const close = () => {
    setOpen(false)
    form.reset()
  }
  const save = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.updateProfile(values), { toast, setErrors: form.setErrors, success: [k('emailChanged'), k('emailChangedBody', { email: values.email })] })
    if (ok) close()
  })
  return (
    <>
      <Field label={t('auth.fields.email')} hint={hint ?? (user.email_verified === false ? k('emailUnverified') : k('emailHint'))} className="span-2">
        <div className="row" style={{ '--gap': '8px' }}>
          <Input value={user.email} disabled style={{ flex: 1 }} />
          <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
            {k('change')}
          </Button>
        </div>
      </Field>
      <Modal
        open={open}
        onClose={close}
        title={k('changeEmailTitle')}
        description={k('changeEmailDescription')}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              {t('ui.cancel')}
            </Button>
            <Button onClick={save}>{k('changeEmail')}</Button>
          </>
        }
      >
        <form className="stack" onSubmit={save} noValidate>
          {form.errors.detail && <Alert tone="danger">{form.errors.detail}</Alert>}
          <Field label={k('newEmail')} required error={form.errors.email}>
            <Input type="email" autoComplete="email" {...form.bind('email')} />
          </Field>
          <Field label={k('currentPassword')} required error={form.errors.current_password}>
            <PasswordInput autoComplete="current-password" {...form.bind('current_password')} />
          </Field>
        </form>
      </Modal>
    </>
  )
}

/**
 * Notification switches saved to /auth/me/preferences/.
 * `options` is [{ key, label, description }] for the switches this audience sees.
 */
export function NotificationSettings({ options }) {
  const { actions } = useData()
  const { k } = useT('account')
  const toast = useToast()
  const [values, setValues] = useState(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let cancelled = false
    actions
      .loadPreferences()
      .then((prefs) => !cancelled && setValues(prefs.notifications))
      .catch(() => !cancelled && setValues({}))
    return () => {
      cancelled = true
    }
  }, [actions])
  if (!values) return <p className="text-sm text-muted">{k('loadingChoices')}</p>
  const save = async () => {
    setSaving(true)
    await attempt(() => actions.savePreferences({ notifications: Object.fromEntries(options.map((o) => [o.key, Boolean(values[o.key])])) }), { toast, success: k('notificationsSaved') })
    setSaving(false)
  }
  return (
    <div className="stack">
      {options.map((o) => (
        <Checkbox key={o.key} label={o.label} description={o.description} checked={Boolean(values[o.key])} onChange={(e) => setValues((v) => ({ ...v, [o.key]: e.target.checked }))} />
      ))}
      <p className="text-xs text-subtle">{k('byEmail')}</p>
      <div>
        <Button variant="secondary" onClick={save} loading={saving}>
          {k('savePreferences')}
        </Button>
      </div>
    </div>
  )
}

/** "Sign out other sessions": revokes every refresh token, then keeps this browser signed in. */
export function SignOutOthers() {
  const { actions } = useData()
  const { k } = useT('account')
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        {k('signOutOthers')}
      </Button>
      <ConfirmDialog
        open={open}
        tone="warning"
        loading={busy}
        onClose={() => setOpen(false)}
        onConfirm={async () => {
          setBusy(true)
          await attempt(() => actions.revokeOtherSessions(), { toast, success: [k('othersSignedOut'), k('othersSignedOutBody')] })
          setBusy(false)
          setOpen(false)
        }}
        title={k('signOutTitle')}
        body={k('signOutBody')}
        confirmLabel={k('signOutConfirm')}
      />
    </>
  )
}

/** Two-step verification with an authenticator app (TOTP). */
export function TwoFactorSettings() {
  const { user, actions } = useData()
  const { t, k } = useT('account')
  const toast = useToast()
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [disabling, setDisabling] = useState(false)
  const off = useForm({ password: '', code: '' }, schema({ password: rules.required(t('auth.fields.password')), code: rules.required(k('code')) }))

  const start = async () => {
    setBusy(true)
    const data = await attempt(() => actions.startTwoFactor(), { toast })
    setBusy(false)
    if (data) setSetup(data)
  }
  const enable = async () => {
    setError('')
    setBusy(true)
    const ok = await attempt(() => actions.enableTwoFactor(code.trim()), { setErrors: (e) => setError(e.detail ?? Object.values(e)[0]) })
    setBusy(false)
    if (ok) {
      setSetup(null)
      setCode('')
      toast.success(k('twoFactorOn'), k('twoFactorOnBody'))
    }
  }
  const disable = off.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.disableTwoFactor(values), { setErrors: off.setErrors, toast, success: k('twoFactorOff') })
    if (ok) {
      setDisabling(false)
      off.reset()
    }
  })

  if (user.two_factor_enabled) {
    return (
      <div className="stack">
        <Alert tone="success">{k('twoFactorStatusOn')}</Alert>
        <div>
          <Button variant="secondary" onClick={() => setDisabling(true)}>
            {k('turnOff')}
          </Button>
        </div>
        <Modal
          open={disabling}
          onClose={() => setDisabling(false)}
          title={k('turnOffTitle')}
          description={k('turnOffDescription')}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDisabling(false)}>
                {t('ui.cancel')}
              </Button>
              <Button variant="destructive" onClick={disable}>
                {k('turnOff')}
              </Button>
            </>
          }
        >
          <form className="stack" onSubmit={disable} noValidate>
            {off.errors.detail && <Alert tone="danger">{off.errors.detail}</Alert>}
            <Field label={t('auth.fields.password')} required error={off.errors.password}>
              <PasswordInput autoComplete="current-password" {...off.bind('password')} />
            </Field>
            <Field label={k('authenticatorCode')} required error={off.errors.code}>
              <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} {...off.bind('code')} />
            </Field>
          </form>
        </Modal>
      </div>
    )
  }
  if (!setup) {
    return (
      <div className="stack">
        <p className="text-sm text-muted">{k('twoFactorIntro')}</p>
        <div>
          <Button variant="secondary" onClick={start} loading={busy}>
            {k('setUp')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="stack">
      <p className="text-sm">{k('step1')}</p>
      <p className="mono strong" style={{ wordBreak: 'break-all', userSelect: 'all' }}>
        {setup.secret.match(/.{1,4}/g).join(' ')}
      </p>
      <p className="text-xs text-subtle">{rich(k('onPhone'), { link: (text) => <a href={setup.otpauth_url}>{text}</a> })}</p>
      <Field label={k('step2')} error={error}>
        <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
      </Field>
      <div className="row" style={{ '--gap': '8px' }}>
        <Button onClick={enable} loading={busy} disabled={code.trim().length !== 6}>
          {k('turnOn')}
        </Button>
        <Button variant="ghost" onClick={() => setSetup(null)}>
          {t('ui.cancel')}
        </Button>
      </div>
    </div>
  )
}
