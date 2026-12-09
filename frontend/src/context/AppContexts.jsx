/* Theme, active restaurant (workspace) and customer cart. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useData } from '../data/store'
import { restaurantsForUser, roleIn } from '../data/selectors'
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

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useStoredState('ros.theme', 'light')
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const theme = preference === 'system' ? (media.matches ? 'dark' : 'light') : preference
      document.documentElement.dataset.theme = theme
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [preference])
  const value = useMemo(() => ({ preference, setPreference }), [preference, setPreference])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext)

// -- workspace (business experience) -------------------------------------------

const WorkspaceContext = createContext(null)

export function WorkspaceProvider({ children }) {
  const { db, user, version, live, actions } = useData()
  const [storedId, setStoredId] = useStoredState('ros.workspace', null)
  const restaurants = useMemo(() => (user ? restaurantsForUser(db, user.id) : []), [db, user, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const restaurant = restaurants.find((r) => r.id === storedId) ?? restaurants[0] ?? null
  const role = restaurant && user ? roleIn(db, user.id, restaurant.id) : null
  const rid = restaurant?.id ?? null

  // Live workspace: (re)load the selected restaurant's data from the API.
  const { loadRestaurant } = actions
  useEffect(() => {
    if (live && rid) loadRestaurant(rid).catch(() => {})
  }, [live, rid, loadRestaurant])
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
