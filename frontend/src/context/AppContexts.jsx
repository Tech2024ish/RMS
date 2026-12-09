/* Theme, active restaurant (workspace) and customer cart. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useData } from '../data/store'
import { restaurantsForUser, roleIn } from '../data/selectors'
import { allows } from '../config/permissions'
import { API_MODE } from '../api/config'
import * as restaurantsApi from '../api/services/restaurants'
import { useQuery } from '../utils/useAsync'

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
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0a1330' : '#ffffff')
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

export function WorkspaceProvider({ children }) {
  const { db, user, version } = useData()
  const [storedId, setStoredId] = useStoredState('ros.workspace', null)
  // API mode: GET /restaurants/ lists only the restaurants the user OWNS. The API
  // has no way yet for managers and staff to find theirs, so they see none.
  const owned = useQuery(API_MODE && user ? (signal) => restaurantsApi.listOwned(user, { signal }) : null, [user?.id])
  const demoRestaurants = useMemo(() => (!API_MODE && user ? restaurantsForUser(db, user.id) : []), [db, user, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const restaurants = useMemo(() => (API_MODE ? owned.data ?? [] : demoRestaurants), [owned.data, demoRestaurants])
  const restaurant = restaurants.find((r) => r.id === storedId) ?? restaurants[0] ?? null
  const role = !restaurant || !user ? null : API_MODE ? 'owner' : roleIn(db, user.id, restaurant.id)

  const value = useMemo(
    () => ({
      restaurants,
      restaurant,
      rid: restaurant?.id ?? null,
      role,
      /** API mode: true until the first list of restaurants has loaded. */
      loading: API_MODE && owned.loading && owned.data === undefined,
      error: API_MODE ? owned.error : null,
      /** Re-reads the restaurant list (after creating or editing a restaurant). */
      refresh: owned.reload,
      /** Mirrors the backend role policy: owner > manager > staff. */
      can: (minimum) => {
        const rank = { staff: 1, manager: 2, owner: 3 }
        return (rank[role] ?? 0) >= rank[minimum]
      },
      /** Named permission check mirroring the backend policy (config/permissions.js). */
      allowed: (permission) => allows(role, permission),
      switchTo: setStoredId,
    }),
    [restaurants, restaurant, role, setStoredId, owned.loading, owned.data, owned.error, owned.reload],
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

  const value = useMemo(() => {
    const count = cart.lines.reduce((s, l) => s + l.quantity, 0)
    const subtotal = cart.lines.reduce((s, l) => s + l.quantity * l.price, 0)
    return {
      ...cart,
      count,
      subtotal,
      add,
      setQuantity,
      setNotes: (notes) => setCart((c) => ({ ...c, notes })),
      clear: () => setCart({ restaurantId: null, lines: [], notes: '' }),
    }
  }, [cart, add, setQuantity, setCart])

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useCart = () => useContext(CartContext)
