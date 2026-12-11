/*
 * "Continue with Google" for sign-in and sign-up alike. Renders Google's own button
 * (required by Google's branding rules) and, for accounts with two-step verification,
 * asks for the authenticator code. Hidden when the platform has no Google client ID
 * (GOOGLE_OAUTH_CLIENT_IDS on the backend) or the Google script cannot load.
 */
import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Field, Input } from '../../../components/ui'
import { useTheme } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { useT } from '../../../i18n/I18nProvider'
import { loadGoogleIdentity, setCredentialHandler } from '../googleIdentity'

/**
 * @param {'customer'|'business'} experience  where the person is signing in
 * @param {'signin'|'signup'} mode            button wording
 * @param {(result: {user, created}) => void} onSignedIn
 */
export function GoogleSignIn({ experience, mode = 'signin', onSignedIn }) {
  const { platform, actions } = useData()
  const { t, k, lang } = useT('auth.google')
  const { theme } = useTheme()
  const clientId = platform?.googleClientId
  const slot = useRef(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // Set when the account needs an authenticator code; the Google credential is reused with it.
  const [pending, setPending] = useState(null)
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')

  const exchange = async (credential, otp = '') => {
    setError('')
    setCodeError('')
    setBusy(true)
    const result = await attempt(() => actions.signInWithGoogle(credential, experience, otp), {
      setErrors: (e) => {
        if (e.otp) {
          setPending(credential)
          if (otp) setCodeError(e.otp)
          return
        }
        setError(e.credential ?? e.detail ?? Object.values(e)[0] ?? k('failed'))
      },
    })
    setBusy(false)
    if (result) {
      setPending(null)
      onSignedIn?.(result)
    }
  }
  const exchangeRef = useRef(exchange)
  useEffect(() => {
    exchangeRef.current = exchange
  })

  useEffect(() => {
    // The button slot is not mounted while the code step is shown; render again after it.
    if (!clientId || pending) return undefined
    let cancelled = false
    loadGoogleIdentity()
      .then((gis) => {
        if (cancelled || !slot.current) return
        setCredentialHandler(gis, clientId, (credential) => exchangeRef.current(credential))
        slot.current.replaceChildren()
        gis.renderButton(slot.current, {
          type: 'standard',
          theme: theme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          shape: 'pill',
          text: mode === 'signup' ? 'signup_with' : 'continue_with',
          logo_alignment: 'center',
          width: Math.min(400, Math.max(200, slot.current.offsetWidth || 320)),
          locale: lang,
        })
        setReady(true)
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [clientId, theme, mode, lang, pending])

  if (!clientId || failed) return null

  return (
    <div className="stack" style={{ '--gap': '12px' }}>
      {error && <Alert tone="danger" title={k('failed')}>{error}</Alert>}
      {pending ? (
        <form
          className="stack"
          style={{ '--gap': '12px' }}
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!code.trim()) return setCodeError(t('auth.signIn.otpHint'))
            exchange(pending, code.trim())
          }}
        >
          <Field label={t('auth.fields.otp')} required error={codeError} hint={k('codeHint')}>
            <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <div className="row" style={{ '--gap': '8px' }}>
            <Button type="button" variant="ghost" onClick={() => [setPending(null), setCode(''), setCodeError('')]}>
              {t('ui.cancel')}
            </Button>
            <Button type="submit" className="spacer" loading={busy}>
              {k('verify')}
            </Button>
          </div>
        </form>
      ) : (
        <div ref={slot} className="google-signin" aria-busy={busy || !ready} style={{ minHeight: 44, display: 'flex', justifyContent: 'center', opacity: busy ? 0.6 : 1, pointerEvents: busy ? 'none' : undefined }} />
      )}
      <div className="auth__divider">{k('or')}</div>
    </div>
  )
}
