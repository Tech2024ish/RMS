/*
 * Data store
 * ---------------------------------------------------------------------------
 * All reads go through `useData()` + the pure functions in selectors.js, and
 * all writes go through the actions below. Every record comes from the Django
 * API: the business workspace (/app) reads the cache in remote.js, and
 * CustomerDataScope gives the customer area (/eat) the cache in customer.js.
 * Nothing but the session hint and UI preferences is kept in the browser.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, clearTokens, hasStoredSession, onMaintenance, onSessionExpired, refreshAccessToken, request, api } from './api'
import { createRemoteActions, createRemoteDb } from './remote'
import { createCustomerActions, createCustomerDb } from './customer'
import { createAdminActions, createAdminDb } from './admin'
import { formatDate, formatTime, setPlatformCurrency } from '../utils/format'
import { translate } from '../i18n/runtime'
import { useToast } from '../components/ui/Toast'

const EXPERIENCE_KEY = 'rms.experience'

const CUSTOMER_POLL_MS = 15000

// Keys written by the old localStorage demo; removed on load so no fake data lingers.
const LEGACY_KEYS = ['ros.demo-db', 'ros.session']

export class ValidationError extends Error {
  constructor(fields, status) {
    super(fields.detail ?? Object.values(fields)[0])
    this.fields = fields
    this.status = status
  }
}

function read(key) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage blocked: the session lasts until reload */
  }
}

const DataContext = createContext(null)

// API caches are module state, never persisted: they are re-read from the server on load.
let remote = createRemoteDb()
let customerDb = createCustomerDb()
let adminDb = createAdminDb()
const EXPERIENCES = ['business', 'customer', 'admin']

for (const key of LEGACY_KEYS) write(key, null)

export function DataProvider({ children }) {
  const [version, setVersion] = useState(0)
  const [session, setSession] = useState(null)
  const [apiUser, setApiUser] = useState(null)
  const [booting, setBooting] = useState(hasStoredSession)
  const [sessionNotice, setSessionNotice] = useState('')
  /** Platform status from /platform/status/: maintenance message and default currency. */
  const [platform, setPlatform] = useState({ maintenance: false, message: '', googleClientId: '', momoEnabled: false })
  const apiUserRef = useRef(null)

  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  /**
   * Signs the API user in (user object) or out (null). Without an experience the
   * current one is kept, so a profile update never moves someone between areas.
   */
  const setApiSession = useCallback((user, experience) => {
    experience = experience ?? (EXPERIENCES.includes(read(EXPERIENCE_KEY)) ? read(EXPERIENCE_KEY) : 'business')
    apiUserRef.current = user ? { ...user, kind: experience, is_active: true } : null
    if (!user) {
      remote = createRemoteDb()
      customerDb = createCustomerDb()
      adminDb = createAdminDb()
      write(EXPERIENCE_KEY, null)
      setApiUser(null)
      setSession(null)
      return
    }
    remote.users = [apiUserRef.current, ...remote.users.filter((u) => u.id !== user.id)]
    write(EXPERIENCE_KEY, experience)
    setApiUser(apiUserRef.current)
    setSession({ userId: user.id, experience, mode: 'api' })
    setSessionNotice('')
  }, [])

  const remoteActions = useMemo(
    () => createRemoteActions(() => remote, () => apiUserRef.current, refresh, setApiSession),
    [refresh, setApiSession],
  )

  // Restore a session after a reload from the stored refresh token.
  useEffect(() => {
    if (!hasStoredSession()) return undefined
    let cancelled = false
    ;(async () => {
      try {
        await refreshAccessToken()
        const user = await api.get('/auth/me/')
        if (cancelled) return
        const stored = read(EXPERIENCE_KEY)
        const experience = stored === 'admin' && user.is_platform_admin ? 'admin' : stored === 'customer' ? 'customer' : 'business'
        setApiSession(user, experience)
        if (experience === 'business') await remoteActions.loadWorkspaces()
      } catch {
        /* expired or revoked: the sign-in page is shown */
      } finally {
        if (!cancelled) setBooting(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [remoteActions, setApiSession])

  // Platform status: maintenance banner and the default display currency.
  useEffect(() => {
    request('GET', '/platform/status/', { auth: false })
      .then((status) => {
        setPlatformCurrency(status.default_currency)
        setPlatform({ maintenance: status.maintenance, message: status.message, googleClientId: status.google_client_id ?? '', momoEnabled: !!status.momo_enabled })
      })
      .catch(() => {})
    return onMaintenance((message) => setPlatform((p) => ({ ...p, maintenance: true, message })))
  }, [])

  useEffect(
    () =>
      onSessionExpired(() => {
        setApiSession(null)
        setSessionNotice(translate('auth.signIn.sessionExpired'))
      }),
    [setApiSession],
  )

  const actions = useMemo(() => {
    // API actions reject with ValidationError so screens show server messages like local ones.
    const viaApi = (fn) => async (...args) => {
      try {
        return await fn(...args)
      } catch (err) {
        if (err instanceof ApiError) throw new ValidationError(err.fields, err.status)
        throw err
      } finally {
        refresh()
      }
    }
    const remoteWrapped = Object.fromEntries(Object.entries(remoteActions).map(([k, fn]) => [k, viaApi(fn)]))
    const customerActions = createCustomerActions(() => customerDb, () => apiUserRef.current, refresh)
    /** Customer profile: account fields go to /auth/me/, taste and notification choices to preferences. */
    const customerProfile = viaApi(async ({ preferences, notifications, ...fields }) => {
      const account = Object.fromEntries(Object.entries(fields).filter(([k]) => ['first_name', 'last_name', 'phone', 'email', 'current_password'].includes(k)))
      if (Object.keys(account).length) await remoteActions.updateProfile(account)
      // The welcome step's "news and offers" choice is the `offers` notification.
      const alerts = preferences?.updates === undefined ? notifications : { ...notifications, offers: Boolean(preferences.updates) }
      if (preferences || alerts) await customerActions.savePreferences({ cuisines: preferences?.cuisines, notifications: alerts })
    })

    return {
      ...remoteWrapped,
      login: (email, password, experience, remember, otp) =>
        remoteWrapped.login(email, password, experience, remember, otp).then(async (user) => {
          if (experience === 'admin' && !user.is_platform_admin) {
            clearTokens()
            setApiSession(null)
            throw new ValidationError({ detail: translate('ui.errors.notAdmin') }, 403)
          }
          if (experience === 'business') await remoteActions.loadWorkspaces()
          return user
        }),
      verifyEmailCode: (email, code, experience) =>
        remoteWrapped.verifyEmailCode(email, code, experience).then(async (result) => {
          if (result.signedIn && experience === 'business') await remoteActions.loadWorkspaces()
          return result
        }),
      signInWithGoogle: (credential, experience, otp) =>
        remoteWrapped.signInWithGoogle(credential, experience, otp).then(async (result) => {
          if (experience === 'business') await remoteActions.loadWorkspaces()
          return result
        }),
      // Polling runs every few seconds: it commits only when something changed.
      pollActivity: remoteActions.pollActivity,
      updateProfile: session?.experience === 'customer' ? customerProfile : remoteWrapped.updateProfile,
      requestPasswordReset: viaApi((email) => request('POST', '/auth/password-reset/request/', { body: { email }, auth: false })),
      confirmPasswordReset: viaApi((body) => request('POST', '/auth/password-reset/confirm/', { body, auth: false })),
      logout: () => {
        let refreshToken = null
        try {
          refreshToken = sessionStorage.getItem('rms.refresh') ?? localStorage.getItem('rms.refresh')
        } catch {
          /* ignore */
        }
        // Blacklist the refresh token server-side; sign out locally whatever the result.
        if (refreshToken) request('POST', '/auth/logout/', { body: { refresh: refreshToken } }).catch(() => {})
        clearTokens()
        setApiSession(null)
      },
    }
  }, [session, refresh, remoteActions, setApiSession])

  const value = useMemo(
    () => {
      const live = session?.mode === 'api'
      const db = remote
      const user = live ? apiUser : null
      return { db, version, session, user, actions, live, booting, sessionNotice, refresh, platform }
    },
    // `version` changes on every commit so consumers re-read the mutable db.
    [version, session, actions, apiUser, booting, sessionNotice, refresh, platform],
  )

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

/**
 * The customer area reads the customer API cache: public restaurants and menus
 * for everyone, plus the signed-in customer's own bookings and orders.
 */
export function CustomerDataScope({ children }) {
  const parent = useContext(DataContext)
  const { refresh, session, live, version } = parent
  const customer = live && session?.experience === 'customer' ? parent.user : null
  const customerRef = useRef(customer)
  customerRef.current = customer

  const customerActions = useMemo(() => {
    const raw = createCustomerActions(() => customerDb, () => customerRef.current, refresh)
    const wrap = (fn) => async (...args) => {
      try {
        return await fn(...args)
      } catch (err) {
        if (err instanceof ApiError) throw new ValidationError(err.fields, err.status)
        throw err
      }
    }
    return Object.fromEntries(Object.entries(raw).map(([k, fn]) => [k, wrap(fn)]))
  }, [refresh])

  useEffect(() => {
    if (!customerDb.restaurantsLoaded) customerActions.loadRestaurants().catch(() => {})
  }, [customerActions])
  // Live updates: the customer's orders and bookings follow the restaurant's progress.
  const toast = useToast()
  useEffect(() => {
    if (!customer) return undefined
    customerActions.loadMine().catch(() => {})
    const name = (rid) => customerDb.restaurants.find((r) => r.id === rid)?.name ?? translate('customer.notify.theRestaurant')
    // Status names come from the locale files (customer.notify.*), so updates follow the interface language.
    const say = (group, status, vars) => {
      const key = `customer.notify.${group}.${status}`
      const text = translate(key, vars)
      return text === key ? translate(`customer.notify.${group}.other`, vars) : text
    }
    const tick = async () => {
      if (document.hidden) return
      try {
        const { orders, reservations } = await customerActions.loadMine()
        for (const o of orders) toast.info(say('order', o.status, { id: o.id }), name(o.restaurant_id))
        for (const r of reservations) toast.info(say('booking', r.status), `${name(r.restaurant_id)} · ${formatDate(r.reservation_date, { weekday: 'short', month: 'short', day: 'numeric' })} ${formatTime(r.start_time)}`)
      } catch {
        /* offline: try again on the next tick */
      }
    }
    const timer = setInterval(tick, CUSTOMER_POLL_MS)
    return () => clearInterval(timer)
  }, [customer, customerActions, toast])

  const value = useMemo(() => {
    const user = customer ? { ...customer, kind: 'customer', favorites: customerDb.favorites, favoriteDishes: customerDb.favoriteDishes, savedDishes: customerDb.savedDishes, preferences: customerDb.preferences } : null
    customerDb.users = user ? [user] : []
    return { ...parent, db: customerDb, user, actions: { ...parent.actions, ...customerActions } }
  }, [parent, customer, customerActions, version]) // eslint-disable-line react-hooks/exhaustive-deps

  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

/** The admin console reads the platform-wide cache from admin.js (platform administrators only). */
export function AdminDataScope({ children }) {
  const parent = useContext(DataContext)
  const { refresh, session, live, version } = parent
  const admin = live && session?.experience === 'admin' && parent.user?.is_platform_admin
  const adminActions = useMemo(() => {
    const raw = createAdminActions(() => adminDb, refresh)
    return Object.fromEntries(
      Object.entries(raw).map(([k, fn]) => [
        k,
        async (...args) => {
          try {
            return await fn(...args)
          } catch (err) {
            if (err instanceof ApiError) throw new ValidationError(err.fields, err.status)
            throw err
          }
        },
      ]),
    )
  }, [refresh])
  useEffect(() => {
    if (admin && !adminDb.loaded && !adminDb.loading) adminActions.loadAdmin().catch(() => {})
  }, [admin, adminActions])
  const value = useMemo(
    () => ({ ...parent, db: adminDb, actions: { ...parent.actions, ...adminActions } }),
    [parent, adminActions, version], // eslint-disable-line react-hooks/exhaustive-deps
  )
  return <DataContext.Provider value={value}>{children}</DataContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useData() {
  const ctx = useContext(DataContext)
  if (!ctx) throw new Error('useData must be used inside DataProvider')
  return ctx
}

/**
 * Run an action and surface validation errors as a toast and/or field errors.
 * Returns the action's result, or undefined when it failed.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function attempt(fn, { toast, setErrors, success } = {}) {
  const fail = (err) => {
    if (err instanceof ValidationError) {
      setErrors?.(err.fields)
      if (!setErrors || err.fields.detail) toast?.error(err.message)
      return undefined
    }
    throw err
  }
  const done = (result) => {
    if (success && toast) toast.success(...[].concat(success))
    return result ?? true
  }
  try {
    const result = fn()
    // API actions are async: the promise resolves to the result, or undefined after showing the error.
    if (result && typeof result.then === 'function') {
      return result.then(done, (err) => {
        if (err instanceof ValidationError) return fail(err)
        console.error(err)
        toast?.error(translate('ui.errors.generic'))
        return undefined
      })
    }
    return done(result)
  } catch (err) {
    return fail(err)
  }
}
