/*
 * Emailed 6-digit codes: the input, the "send a new code" button, and the whole
 * "confirm your email" step shown after sign-up (or when an unconfirmed account signs in).
 * The backend allows one code per minute per address, so the button waits as long.
 */
import { useEffect, useState } from 'react'
import { Alert, Button, Field, Input } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { useT } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'

const RESEND_SECONDS = 60

/** The code box: digits only, one-time-code autofill on phones. */
export function CodeField({ value, onChange, error, autoFocus = true }) {
  const { k } = useT('auth.code')
  return (
    <Field label={k('label')} required error={error} hint={k('hint')}>
      <Input
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        style={{ letterSpacing: '0.4em', fontSize: 'var(--text-lg)', textAlign: 'center' }}
      />
    </Field>
  )
}

/** "Send a new code", disabled for a minute after each send. */
export function ResendCode({ onResend }) {
  const { k } = useT('auth.code')
  const [wait, setWait] = useState(RESEND_SECONDS)
  const [sending, setSending] = useState(false)
  useEffect(() => {
    if (wait <= 0) return undefined
    const timer = setTimeout(() => setWait((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [wait])
  return (
    <Button
      type="button"
      variant="ghost"
      disabled={wait > 0 || sending}
      loading={sending}
      onClick={async () => {
        setSending(true)
        const sent = await onResend()
        setSending(false)
        if (sent) setWait(RESEND_SECONDS)
      }}
    >
      {wait > 0 ? k('resendIn', { seconds: wait }) : k('resend')}
    </Button>
  )
}

/**
 * Confirms a new account's email, then signs in.
 * onVerified({ user, signedIn }): signedIn is false for accounts with two-step verification.
 */
export function VerifyEmailStep({ email, experience, onVerified, onBack }) {
  const { actions } = useData()
  const { t, k } = useT('auth.code')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (code.length !== 6) return setError(k('incomplete'))
    setBusy(true)
    setError('')
    const result = await attempt(() => actions.verifyEmailCode(email, code, experience), {
      setErrors: (errs) => setError(errs.code ?? errs.detail ?? Object.values(errs)[0]),
    })
    setBusy(false)
    if (result) onVerified(result)
  }
  const resend = async () => {
    setError('')
    const ok = await attempt(() => actions.resendEmailCode(email), { setErrors: (errs) => setError(errs.detail ?? Object.values(errs)[0]) })
    if (ok) setNotice(k('resent'))
    return Boolean(ok)
  }
  return (
    <form className="stack" style={{ '--gap': '18px' }} onSubmit={submit} noValidate>
      <div>
        <h1 className="auth__title">{k('verifyTitle')}</h1>
        <p className="auth__subtitle">{rich(k('verifyBody', { email }), { b: (text) => <strong key="b">{text}</strong> })}</p>
      </div>
      {notice && !error && <Alert tone="success">{notice}</Alert>}
      <CodeField value={code} onChange={setCode} error={error} />
      <Button type="submit" size="lg" block loading={busy}>
        {k('verify')}
      </Button>
      <div className="row row--between" style={{ flexWrap: 'wrap' }}>
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack}>
            {t('ui.back')}
          </Button>
        ) : (
          <span />
        )}
        <ResendCode onResend={resend} />
      </div>
      <p className="text-xs text-subtle">{k('spam')}</p>
    </form>
  )
}
