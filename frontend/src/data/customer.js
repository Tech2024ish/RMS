/*
 * API-backed data for the customer area (/eat).
 * ---------------------------------------------------------------------------
 * Browsing uses the public endpoints (no sign-in): /public/restaurants/,
 * /restaurants/:id/menu/ and /public/restaurants/:id/availability/.
 * A signed-in customer books and orders through /me/reservations/ and
 * /me/orders/, which the restaurant team then sees in /app.
 *
 * Collections use the demo database's shapes so the existing customer screens
 * and selectors work unchanged. Favourites and taste preferences are UI
 * preferences with no backend model: they stay in localStorage per account.
 */
import { api, ApiError } from './api.js'

const LISTING = { cuisine: '', price_level: 2, rating: 0, review_count: 0, neighborhood: '', image: '', accepts_reservations: true, opening_hours: '', tags: [] }

export const createCustomerDb = () => ({
  users: [],
  restaurants: [],
  categories: [],
  items: [],
  orders: [],
  reservations: [],
  payments: [],
  tables: [],
  memberships: [],
  /** `${rid}|${date}|${party}` → slots from the availability endpoint */
  availability: {},
  menusLoaded: {},
  restaurantsLoaded: false,
})

function mapRestaurant(r) {
  const neighborhood = (r.address ?? '').split(',').map((s) => s.trim()).filter(Boolean).at(-1) ?? ''
  return { ...r, is_active: true, review_state: 'approved', listing: { ...LISTING, neighborhood }, settings: {} }
}

const prefsKey = (uid) => `rms.customer-prefs.${uid}`
export function readPrefs(uid) {
  try {
    return JSON.parse(localStorage.getItem(prefsKey(uid))) ?? {}
  } catch {
    return {}
  }
}
function writePrefs(uid, prefs) {
  try {
    localStorage.setItem(prefsKey(uid), JSON.stringify(prefs))
  } catch {
    /* ignore */
  }
}

export function createCustomerActions(getDb, getUser, commit) {
  const db = getDb
  const me = () => {
    const user = getUser()
    if (!user) throw new ApiError(401, { detail: 'Please sign in to continue.' })
    return user
  }

  async function loadRestaurants() {
    db().restaurants = (await api.getAll('/public/restaurants/')).map(mapRestaurant)
    db().restaurantsLoaded = true
    commit()
  }

  async function loadMenu(rid) {
    const menu = await api.get(`/restaurants/${rid}/menu/`)
    const categories = menu.categories.map((c) => ({ id: c.id, restaurant: rid, name: c.name, description: c.description, position: c.position, is_active: true }))
    const ids = new Set(categories.map((c) => c.id))
    db().categories = [...db().categories.filter((c) => c.restaurant !== rid), ...categories]
    db().items = [...db().items.filter((i) => !ids.has(i.category)), ...menu.categories.flatMap((c) => c.items.map((i) => ({ ...i, category: c.id, is_available: true })))]
    db().menusLoaded[rid] = true
    commit()
  }

  async function loadMine() {
    me()
    const [orders, reservations] = await Promise.all([api.getAll('/me/orders/'), api.getAll('/me/reservations/')])
    db().orders = orders
    db().reservations = reservations.map((r) => ({ ...r, customer_id: getUser().id }))
    commit()
  }

  return {
    loadRestaurants,
    loadMenu,
    loadMine,
    loadAvailability: async (rid, date, partySize) => {
      const res = await api.get(`/public/restaurants/${rid}/availability/`, { date, party_size: partySize })
      db().availability[`${rid}|${date}|${partySize}`] = res.slots
      commit()
      return res.slots
    },
    bookTable: async (rid, { reservation_date, start_time, party_size, notes = '' }) => {
      me()
      const res = await api.post('/me/reservations/', { restaurant_id: rid, reservation_date, start_time, party_size, notes })
      await loadMine()
      return db().reservations.find((r) => r.id === res.id) ?? res
    },
    cancelMyReservation: async (id) => {
      me()
      await api.delete(`/me/reservations/${id}/`)
      await loadMine()
    },
    placeOrder: async (rid, { notes = '', items, reservation_id = null }) => {
      me()
      const order = await api.post('/me/orders/', { restaurant_id: rid, notes, reservation_id, items })
      await loadMine()
      return order
    },
    toggleFavorite: async (rid) => {
      const user = me()
      const prefs = readPrefs(user.id)
      const favorites = new Set(prefs.favorites ?? [])
      if (favorites.has(rid)) favorites.delete(rid)
      else favorites.add(rid)
      writePrefs(user.id, { ...prefs, favorites: [...favorites] })
      commit()
    },
    updateProfile: async ({ preferences, ...fields }) => {
      const user = me()
      if (Object.keys(fields).some((k) => k !== 'phone')) throw new ApiError(405, { detail: 'Profile editing is not available yet: the API exposes the profile read-only.' })
      // Only taste preferences are kept, on this device; the API profile is read-only.
      if (preferences) writePrefs(user.id, { ...readPrefs(user.id), preferences })
      commit()
    },
  }
}
