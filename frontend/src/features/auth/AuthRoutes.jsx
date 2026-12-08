import { Navigate, useLocation } from 'react-router-dom'
import { SignIn } from './pages/SignIn'
import { CustomerRegister, Welcome } from './pages/CustomerRegister'
import { ForgotPassword, ResetPassword, VerifyEmail } from './pages/Recovery'
import { Onboarding } from './pages/Onboarding'
import { useData } from '../../data/store'
import { HOME } from '../../config/routes'

/** Auth pages are mounted at fixed paths (see config/routes.js) and chosen here. */
export default function AuthRoutes() {
  const { pathname } = useLocation()
  const { session } = useData()

  // Signed-in people skip the entry screens, except business owners adding a restaurant.
  const entry = ['/sign-in', '/register', '/business/sign-in', '/business/register', '/admin/sign-in'].includes(pathname)
  if (session && entry) return <Navigate to={HOME[session.experience]} replace />

  switch (pathname) {
    case '/business/sign-in':
      return <SignIn experience="business" />
    case '/admin/sign-in':
      return <SignIn experience="admin" />
    case '/sign-in':
      return <SignIn experience="customer" />
    case '/business/register':
    case '/business/onboarding':
      return <Onboarding />
    case '/register':
      return <CustomerRegister />
    case '/welcome':
      return <Welcome />
    case '/forgot-password':
      return <ForgotPassword />
    case '/reset-password':
      return <ResetPassword />
    case '/verify-email':
      return <VerifyEmail />
    default:
      return <Navigate to="/" replace />
  }
}
