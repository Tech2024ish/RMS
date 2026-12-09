/*
 * Account controls shared by the business Settings and the customer Profile:
 * email change, notification choices, other sessions and two-step verification.
 * Everything here is stored by the API (/auth/me/, /auth/me/preferences/,
 * /auth/sessions/revoke/, /auth/2fa/*).
 */
import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, ConfirmDialog, Field, Input, Modal, PasswordInput, rules, schema, useForm, useToast } from '../../components/ui'
import { attempt, useData } from '../../data/store'

/** Email shown read-only with a "Change" button: a new email needs the password and is confirmed again. */
export function EmailSetting({ hint }) {
  const { user, actions } = useData()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const form = useForm({ email: '', current_password: '' }, schema({ email: rules.email, current_password: rules.required('Current password') }))
  const close = () => {
    setOpen(false)
    form.reset()
  }
  const save = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.updateProfile(values), { toast, setErrors: form.setErrors, success: ['Email changed', `We sent a confirmation link to ${values.email}.`] })
    if (ok) close()
  })
  return (
    <>
      <Field label="Email" hint={hint ?? (user.email_verified === false ? 'Not confirmed yet: check your inbox for the link.' : 'The address you sign in with.')} className="span-2">
        <div className="row" style={{ '--gap': '8px' }}>
          <Input value={user.email} disabled style={{ flex: 1 }} />
          <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
            Change
          </Button>
        </div>
      </Field>
      <Modal
        open={open}
        onClose={close}
        title="Change your email"
        description="You will sign in with the new address. We send it a confirmation link."
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button onClick={save}>Change email</Button>
          </>
        }
      >
        <form className="stack" onSubmit={save} noValidate>
          {form.errors.detail && <Alert tone="danger">{form.errors.detail}</Alert>}
          <Field label="New email" required error={form.errors.email}>
            <Input type="email" autoComplete="email" {...form.bind('email')} />
          </Field>
          <Field label="Current password" required error={form.errors.current_password}>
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
  if (!values) return <p className="text-sm text-muted">Loading your choices…</p>
  const save = async () => {
    setSaving(true)
    await attempt(() => actions.savePreferences({ notifications: Object.fromEntries(options.map((o) => [o.key, Boolean(values[o.key])])) }), { toast, success: 'Notification preferences saved' })
    setSaving(false)
  }
  return (
    <div className="stack">
      {options.map((o) => (
        <Checkbox key={o.key} label={o.label} description={o.description} checked={Boolean(values[o.key])} onChange={(e) => setValues((v) => ({ ...v, [o.key]: e.target.checked }))} />
      ))}
      <p className="text-xs text-subtle">Alerts are sent by email.</p>
      <div>
        <Button variant="secondary" onClick={save} loading={saving}>
          Save preferences
        </Button>
      </div>
    </div>
  )
}

/** "Sign out other sessions": revokes every refresh token, then keeps this browser signed in. */
export function SignOutOthers() {
  const { actions } = useData()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Sign out other sessions
      </Button>
      <ConfirmDialog
        open={open}
        tone="warning"
        loading={busy}
        onClose={() => setOpen(false)}
        onConfirm={async () => {
          setBusy(true)
          await attempt(() => actions.revokeOtherSessions(), { toast, success: ['Other sessions signed out', 'Every other browser and device must sign in again.'] })
          setBusy(false)
          setOpen(false)
        }}
        title="Sign out everywhere else?"
        body="Any other browser or device signed in to your account will need to sign in again. You stay signed in here."
        confirmLabel="Sign out others"
      />
    </>
  )
}

/** Two-step verification with an authenticator app (TOTP). */
export function TwoFactorSettings() {
  const { user, actions } = useData()
  const toast = useToast()
  const [setup, setSetup] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [disabling, setDisabling] = useState(false)
  const off = useForm({ password: '', code: '' }, schema({ password: rules.required('Password'), code: rules.required('Code') }))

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
      toast.success('Two-step verification is on', 'You will be asked for a code each time you sign in.')
    }
  }
  const disable = off.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.disableTwoFactor(values), { setErrors: off.setErrors, toast, success: 'Two-step verification is off' })
    if (ok) {
      setDisabling(false)
      off.reset()
    }
  })

  if (user.two_factor_enabled) {
    return (
      <div className="stack">
        <Alert tone="success">On. Sign-in asks for a code from your authenticator app.</Alert>
        <div>
          <Button variant="secondary" onClick={() => setDisabling(true)}>
            Turn off
          </Button>
        </div>
        <Modal
          open={disabling}
          onClose={() => setDisabling(false)}
          title="Turn off two-step verification?"
          description="Confirm with your password and a current code."
          footer={
            <>
              <Button variant="secondary" onClick={() => setDisabling(false)}>
                Cancel
              </Button>
              <Button variant="destructive" onClick={disable}>
                Turn off
              </Button>
            </>
          }
        >
          <form className="stack" onSubmit={disable} noValidate>
            {off.errors.detail && <Alert tone="danger">{off.errors.detail}</Alert>}
            <Field label="Password" required error={off.errors.password}>
              <PasswordInput autoComplete="current-password" {...off.bind('password')} />
            </Field>
            <Field label="Authenticator code" required error={off.errors.code}>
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
        <p className="text-sm text-muted">Add a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…) when you sign in.</p>
        <div>
          <Button variant="secondary" onClick={start} loading={busy}>
            Set up
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="stack">
      <p className="text-sm">
        1. In your authenticator app, add an account and enter this setup key (time-based):
      </p>
      <p className="mono strong" style={{ wordBreak: 'break-all', userSelect: 'all' }}>
        {setup.secret.match(/.{1,4}/g).join(' ')}
      </p>
      <p className="text-xs text-subtle">
        On a phone you can <a href={setup.otpauth_url}>open the key in your authenticator app</a> instead.
      </p>
      <Field label="2. Enter the 6-digit code it shows" error={error}>
        <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} />
      </Field>
      <div className="row" style={{ '--gap': '8px' }}>
        <Button onClick={enable} loading={busy} disabled={code.trim().length !== 6}>
          Turn on
        </Button>
        <Button variant="ghost" onClick={() => setSetup(null)}>
          Cancel
        </Button>
      </div>
    </div>
  )
}
