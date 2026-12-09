/** Where each experience lands after sign-in. */
export const HOME = { business: '/app', customer: '/eat', admin: '/admin' }

/** Each experience has its own entry point. Admin sign-in is never linked publicly. */
export const SIGN_IN = { business: '/business/sign-in', customer: '/sign-in', admin: '/admin/sign-in' }

export const AUTH_PATHS = [
  '/sign-in',
  '/register',
  '/welcome',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/business/sign-in',
  '/business/register',
  '/business/onboarding',
  '/admin/sign-in',
]
