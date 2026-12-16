/* Theme, active restaurant (workspace) and customer cart. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useData } from '../data/store'
import { useToast } from '../components/ui/Toast'
import { restaurantsForUser, roleIn } from '../data/selectors'
import { useCurrency } from '../utils/format'
import { translate } from '../i18n/runtime'
import { allows } from '../config/permissions'

function useStoredState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : JSON.parse(raw)
    } catch {
      return initial
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      /* ignore */
    }
  }, [key, value])
  return [value, setValue]
}

// -- theme -------------------------------------------------------------------

const ThemeContext = createContext(null)

const DARK_QUERY = '(prefers-color-scheme: dark)'

/**
 * `preference` is what the person chose (light, dark or system); `theme` is
 * what is on screen. index.html applies the stored theme before first paint,
 * so there is no flash of the wrong theme on load.
 */
export function ThemeProvider({ children }) {
  const [preference, setPreference] = useStoredState('ros.theme', 'system')
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(DARK_QUERY).matches)

  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY)
    const onChange = () => setSystemDark(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const theme = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f0e0d' : '#ffffff')
  }, [theme])

  /**
   * Flips light/dark. Given the click event, the new theme grows as a circle
   * from the pointer (View Transitions API); otherwise it simply swaps.
   */
  const toggle = useCallback(
    (event) => {
      const next = theme === 'dark' ? 'light' : 'dark'
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (!document.startViewTransition || reduced) {
        setPreference(next)
        return
      }
      const x = event?.clientX ?? window.innerWidth - 40
      const y = event?.clientY ?? 32
      const root = document.documentElement
      root.style.setProperty('--vt-x', `${x}px`)
      root.style.setProperty('--vt-y', `${y}px`)
      root.style.setProperty('--vt-r', `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`)
      document.startViewTransition(() => {
        root.dataset.theme = next // apply synchronously so the snapshot shows the new theme
        setPreference(next)
      })
    },
    [theme, setPreference],
  )

  const value = useMemo(() => ({ preference, setPreference, theme, toggle }), [preference, setPreference, theme, toggle])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext)

// -- workspace (business experience) -------------------------------------------

const WorkspaceContext = createContext(null)

/** How often the business workspace checks for new orders and bookings. */
const LIVE_POLL_MS = 8000

export function WorkspaceProvider({ children }) {
  const { db, user, version, live, actions } = useData()
  const [storedId, setStoredId] = useStoredState('ros.workspace', null)
  const restaurants = useMemo(() => (user ? restaurantsForUser(db, user.id) : []), [db, user, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const restaurant = restaurants.find((r) => r.id === storedId) ?? restaurants[0] ?? null
  const role = restaurant && user ? roleIn(db, user.id, restaurant.id) : null
  const rid = restaurant?.id ?? null
  useCurrency(restaurant?.currency)

  // Live workspace: (re)load the selected restaurant's data from the API.
  const { loadRestaurant } = actions
  useEffect(() => {
    if (live && rid) loadRestaurant(rid).catch(() => {})
  }, [live, rid, loadRestaurant])
  // Live updates: poll the activity fingerprint while the tab is visible.
  const { pollActivity } = actions
  const toast = useToast()
  const loaded = Boolean(live && rid && db.status[rid]?.loaded)
  useEffect(() => {
    if (!loaded) return undefined
    let busy = false
    const tick = async () => {
      if (busy || document.hidden) return
      busy = true
      try {
        const { newOrders, newReservations } = await pollActivity(rid)
        if (newOrders) toast.info(translate('business.live.newOrders', { count: newOrders }), translate('business.live.newOrdersBody'))
        if (newReservations) toast.info(translate('business.live.newBookings', { count: newReservations }), translate('business.live.newBookingsBody'))
      } catch {
        /* offline or signed out: try again on the next tick */
      } finally {
        busy = false
      }
    }
    const timer = setInterval(tick, LIVE_POLL_MS)
    const onVisible = () => !document.hidden && tick()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [loaded, rid, pollActivity, toast])

  const loadState = live && rid ? db.status[rid] : null
  const status = useMemo(() => (live ? { errors: {}, ...(loadState ?? { loading: true }) } : { loaded: true, errors: {} }), [live, loadState, version]) // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(
    () => ({
      restaurants,
      restaurant,
      rid,
      role,
      /** API load state for the selected restaurant: { loading, loaded, errors }. */
      status,
      reload: () => (rid ? loadRestaurant(rid) : Promise.resolve()),
      /** Mirrors the backend role policy: owner > manager > staff. */
      can: (minimum) => {
        const rank = { staff: 1, manager: 2, owner: 3 }
        return (rank[role] ?? 0) >= rank[minimum]
      },
      /** Named permission check mirroring the backend policy (config/permissions.js). */
      allowed: (permission) => allows(role, permission),
      switchTo: setStoredId,
    }),
    [restaurants, restaurant, rid, role, setStoredId, status, loadRestaurant],
  )
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useWorkspace = () => useContext(WorkspaceContext)

// -- cart (customer experience) ------------------------------------------------

const CartContext = createContext(null)

/** A cart belongs to one restaurant; adding from another asks to start over. */
export function CartProvider({ children }) {
  const [cart, setCart] = useStoredState('ros.cart', { restaurantId: null, lines: [], notes: '' })

  const add = useCallback(
    (restaurantId, item, quantity = 1) =>
      setCart((c) => {
        const base = c.restaurantId === restaurantId ? c : { restaurantId, lines: [], notes: '' }
        const existing = base.lines.find((l) => l.id === item.id)
        const lines = existing
          ? base.lines.map((l) => (l.id === item.id ? { ...l, quantity: l.quantity + quantity } : l))
          : [...base.lines, { id: item.id, name: item.name, price: Number(item.price), quantity }]
        return { ...base, lines }
      }),
    [setCart],
  )

  const setQuantity = useCallback(
    (id, quantity) =>
      setCart((c) => ({ ...c, lines: quantity <= 0 ? c.lines.filter((l) => l.id !== id) : c.lines.map((l) => (l.id === id ? { ...l, quantity } : l)) })),
    [setCart],
  )

  /** Brings names and prices up to date with the live menu: items are { id, name, price }. */
  const sync = useCallback(
    (items) =>
      setCart((c) => ({
        ...c,
        lines: c.lines.map((l) => {
          const item = items.find((i) => i.id === l.id)
          return item ? { ...l, name: item.name, price: Number(item.price) } : l
        }),
      })),
    [setCart],
  )

  const value = useMemo(() => {
    const count = cart.lines.reduce((s, l) => s + l.quantity, 0)
    const subtotal = cart.lines.reduce((s, l) => s + l.quantity * l.price, 0)
    return {
      ...cart,
      count,
      subtotal,
      add,
      setQuantity,
      sync,
      setNotes: (notes) => setCart((c) => ({ ...c, notes })),
      clear: () => setCart({ restaurantId: null, lines: [], notes: '' }),
    }
  }, [cart, add, setQuantity, sync, setCart])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useCart = () => useContext(CartContext)
