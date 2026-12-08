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

/** Demo restaurant-team accounts, one per role, all members of Olea Kitchen & Bar. */
export const TEAM_DEMO_ACCOUNTS = {
  owner: { email: 'owner@restaurantos.demo', password: 'demo1234' },
  manager: { email: 'daniel.mensah@olea.demo', password: 'demo1234' },
  staff: { email: 'lucia.garcia@olea.demo', password: 'demo1234' },
}

export const DEMO_ACCOUNTS = {
  business: { email: 'owner@restaurantos.demo', password: 'demo1234' },
  customer: { email: 'customer@restaurantos.demo', password: 'demo1234' },
  admin: { email: 'admin@restaurantos.demo', password: 'demo1234' },
}
