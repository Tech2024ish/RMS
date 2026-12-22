import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useData } from './data/store'
import { CartProvider, WorkspaceProvider } from './context/AppContexts'
import { AdminDataScope, CustomerDataScope } from './data/store'
import { PageLoader } from './components/ui'
import { ErrorBoundary } from './components/ErrorBoundary'
import RenderError from './features/shared/RenderError'
import { useI18n } from './i18n/I18nProvider'
import { rich } from './i18n/rich'
import { AUTH_PATHS, HOME, SIGN_IN } from './config/routes'

// Each experience is its own bundle so customers never download the admin console.
const Marketing = lazy(() => import('./features/marketing/LandingPage'))
const Auth = lazy(() => import('./features/auth/AuthRoutes'))
const Business = lazy(() => import('./features/business/BusinessRoutes'))
const Customer = lazy(() => import('./features/customer/CustomerRoutes'))
const Admin = lazy(() => import('./features/admin/AdminRoutes'))
const DesignSystem = lazy(() => import('./features/design-system/DesignSystemPage'))
const NotFound = lazy(() => import('./features/shared/NotFound'))

/** Lets only a session of the right experience through; anyone else goes to the right door. */
function RequireExperience({ experience, children }) {
  const { session, booting } = useData()
  const { t } = useI18n()
  const location = useLocation()
  if (booting) return <PageLoader label={t('common.restoring')} />
  if (!session) return <Navigate to={SIGN_IN[experience]} replace state={{ from: location.pathname }} />
  if (session.experience !== experience) return <Navigate to={HOME[session.experience]} replace />
  return children
}

/**
 * New pages start at the top. A link with a hash (e.g. "/#features") scrolls to
 * that section instead, waiting for lazily loaded pages to render it first.
 * Depending on `key` means clicking the same section link twice still scrolls.
 */
function ScrollManager() {
  const { pathname, hash, key } = useLocation()
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0)
      return undefined
    }
    const id = decodeURIComponent(hash.slice(1))
    let frame
    let tries = 0
    const attempt = () => {
      const el = document.getElementById(id)
      if (el) {
        const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
      } else if (tries++ < 60) {
        frame = requestAnimationFrame(attempt)
      }
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [pathname, hash, key])
  return null
}

/** Shown on every page while the platform is in maintenance mode. */
function MaintenanceBanner() {
  const { platform } = useData()
  const { t } = useI18n()
  if (!platform?.maintenance) return null
  return (
    <div role="status" style={{ background: 'var(--color-warning-soft)', color: 'var(--color-text)', padding: '10px 16px', textAlign: 'center', fontSize: 'var(--text-sm)' }}>
      <strong>{t('common.maintenance')}</strong> {platform.message || t('common.maintenanceDefault')}
    </div>
  )
}

/** Reminds a signed-in person to confirm their email address, with a resend button. */
function VerifyEmailBanner() {
  const { user, live, actions } = useData()
  const { pathname } = useLocation()
  const { t } = useI18n()
  const [state, setState] = useState('idle')
  if (!live || !user || user.email_verified !== false || pathname.startsWith('/verify-email')) return null
  const resend = async () => {
    setState('sending')
    try {
      await actions.requestEmailVerification()
      setState('sent')
    } catch {
      setState('failed')
    }
  }
  return (
    <div role="status" style={{ background: 'var(--color-info-soft)', padding: '8px 16px', textAlign: 'center', fontSize: 'var(--text-sm)' }}>
      {rich(t('common.verifyEmail', { email: user.email }), { link: (text) => <Link key="l" to="/verify-email" className="strong">{text}</Link> })}{' '}
      {state === 'sent' ? (
        <strong>{t('common.linkSent')}</strong>
      ) : (
        <button type="button" className="link" onClick={resend} disabled={state === 'sending'} style={{ textDecoration: 'underline' }}>
          {state === 'failed' ? t('ui.retry') : t('common.sendLink')}
        </button>
      )}
    </div>
  )
}

export default function App() {
  const { t } = useI18n()
  const { pathname } = useLocation()
  return (
    <>
      <a className="skip-link" href="#main">
        {t('common.skip')}
      </a>
      <ScrollManager />
      <MaintenanceBanner />
      <VerifyEmailBanner />
      {/* A screen that fails to render shows RenderError, not a blank app; changing route recovers. */}
      <ErrorBoundary resetKey={pathname} fallback={({ reset }) => <RenderError onRetry={reset} />}>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route index element={<Marketing />} />
            <Route path="/design-system" element={<DesignSystem />} />
            {AUTH_PATHS.map((path) => (
              <Route key={path} path={path} element={<Auth />} />
            ))}
            <Route
              path="/app/*"
              element={
                <RequireExperience experience="business">
                  <WorkspaceProvider>
                    <Business />
                  </WorkspaceProvider>
                </RequireExperience>
              }
            />
            <Route
              path="/eat/*"
              element={
                <CartProvider>
                  <CustomerDataScope>
                    <Customer />
                  </CustomerDataScope>
                </CartProvider>
              }
            />
            <Route
              path="/admin/*"
              element={
                <RequireExperience experience="admin">
                  <AdminDataScope>
                    <Admin />
                  </AdminDataScope>
                </RequireExperience>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </>
  )
}
