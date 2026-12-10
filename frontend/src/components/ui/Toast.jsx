import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import { cx } from '../../utils/cx'
import { Button } from './Button'
import { Icon } from './Icon'
import { translate } from '../../i18n/runtime'

const ToastContext = createContext(null)

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), [])

  const push = useCallback(
    (tone, title, body) => {
      const id = Math.random().toString(36).slice(2)
      setToasts((t) => [...t.slice(-3), { id, tone, title, body }])
      setTimeout(() => dismiss(id), 4500)
    },
    [dismiss],
  )

  const api = useMemo(
    () => ({
      success: (title, body) => push('success', title, body),
      error: (title, body) => push('error', title, body),
      info: (title, body) => push('info', title, body),
    }),
    [push],
  )

  const icons = { success: 'checkCircle', error: 'alert', info: 'info' }
  const colors = { success: 'var(--color-success)', error: 'var(--color-danger)', info: 'var(--color-info)' }

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toaster" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className={cx('toast', `toast--${t.tone}`)} role={t.tone === 'error' ? 'alert' : 'status'}>
            <Icon name={icons[t.tone]} style={{ color: colors[t.tone], marginTop: 2 }} />
            <div style={{ flex: 1 }}>
              <p className="toast__title">{t.title}</p>
              {t.body && <p className="toast__body">{t.body}</p>}
            </div>
            <Button variant="ghost" size="sm" iconOnly icon="x" label={translate('ui.dismissNotification')} onClick={() => dismiss(t.id)} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside ToastProvider')
  return ctx
}
