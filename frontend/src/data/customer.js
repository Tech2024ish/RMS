/*
 * API-backed data for the customer area (/eat).
 * ---------------------------------------------------------------------------
 * Browsing uses the public endpoints (no sign-in): /public/restaurants/,
 * /restaurants/:id/menu/, /public/restaurants/:id/availability/ and reviews.
 * A signed-in customer books, orders, saves favourites and reviews through
 * /me/*, which the restaurant team then sees in /app.
 *
 * Collections use the frontend data model's shapes so the existing customer
 * screens and selectors work unchanged. Nothing here is kept in the browser.
 */
import { api, ApiError, mediaUrl } from './api.js'
import { mapRestaurant as mapApiRestaurant } from './remote.js'
import { translate } from '../i18n/runtime.js'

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
  /** Restaurant ids the signed-in guest saved. */
  favorites: [],
  /** Menu item ids the signed-in guest saved with the heart on a menu. */
  favoriteDishes: [],
  /** The saved dishes with their restaurant, newest first, for the Favourites page. */
  savedDishes: [],
  /** { cuisines: [], notifications: {...} } from /auth/me/preferences/ */
  preferences: null,
  /** rid → public reviews */
  reviews: {},
  myReviews: [],
  /** Restaurants where the guest may leave a review (ordered from or visited). */
  reviewable: [],
  /** `${rid}|${date}|${party}` → slots from the availability endpoint */
  availability: {},
  menusLoaded: {},
  /** rid → true when the last menu read failed (the page offers a retry). */
  menuErrors: {},
  restaurantsLoaded: false,
  /** True when the last restaurant list read failed. */
  restaurantsError: false,
  featuredDishes: [],
  featuredLoaded: false,
  /** Menus read for the home page's dish search: { loading, ready, partial }. */
  dishSearch: { loading: false, ready: false, partial: false },
})

/** Most restaurants whose menus the home page reads for dish search. */
const MENU_SEARCH_LIMIT = 40

const mapRestaurant = (r) => mapApiRestaurant({ ...r, is_active: true, review_state: 'approved' })

export function createCustomerActions(getDb, getUser, commit) {
  const db = getDb
  const me = () => {
    const user = getUser()
    if (!user) throw new ApiError(401, { detail: translate('ui.errors.signInFirst') })
    return user
  }

  async function loadRestaurants() {
    try {
      db().restaurants = (await api.getAll('/public/restaurants/')).map(mapRestaurant)
      db().restaurantsLoaded = true
      db().restaurantsError = false
    } catch (err) {
      db().restaurantsError = true
      throw err
    } finally {
      commit()
    }
  }

  /** GET /public/dishes/featured/: popular dishes from every public restaurant, for the home page. */
  async function loadFeaturedDishes() {
    const dishes = await api.get('/public/dishes/featured/', { limit: 12 })
    db().featuredDishes = dishes.map((d) => ({ ...d, image: mediaUrl(d.image_url) }))
    db().featuredLoaded = true
    commit()
  }

  async function loadMenu(rid) {
    let menu
    try {
      menu = await api.get(`/restaurants/${rid}/menu/`)
    } catch (err) {
      db().menuErrors[rid] = true
      commit()
      throw err
    }
    db().menuErrors[rid] = false
    const categories = menu.categories.map((c) => ({ id: c.id, restaurant: rid, name: c.name, description: c.description, position: c.position, is_active: true }))
    const ids = new Set(categories.map((c) => c.id))
    db().categories = [...db().categories.filter((c) => c.restaurant !== rid), ...categories]
    db().items = [...db().items.filter((i) => !ids.has(i.category)), ...menu.categories.flatMap((c) => c.items.map((i) => ({ ...i, image: mediaUrl(i.image_url), category: c.id })))]
    db().menusLoaded[rid] = true
    commit()
  }

  const stamp = (rows) => rows.map((r) => `${r.id}:${r.status}:${r.updated_at}`).join('|')

  /** Reads the customer's orders and bookings; returns those whose status changed since the last read. */
  async function loadMine() {
    me()
    let orders, reservations
    try {
      ;[orders, reservations] = await Promise.all([api.getAll('/me/orders/'), api.getAll('/me/reservations/')])
    } catch (err) {
      // Only the first read shows an error; later polls keep the last good lists.
      if (!db().mineLoaded) {
        db().mineError = true
        commit()
      }
      throw err
    }
    db().mineError = false
    const before = { orders: db().orders, reservations: db().reservations }
    const changed = (prev, next) =>
      next.filter((row) => {
        const old = prev.find((p) => p.id === row.id)
        return old && old.status !== row.status
      })
    const updates = db().mineLoaded ? { orders: changed(before.orders, orders), reservations: changed(before.reservations, reservations) } : { orders: [], reservations: [] }
    if (db().mineLoaded && stamp(orders) === stamp(before.orders) && stamp(reservations) === stamp(before.reservations)) return updates
    db().orders = orders
    db().reservations = reservations.map((r) => ({ ...r, customer_id: getUser().id }))
    if (!db().mineLoaded) await loadAccount()
    else setPayments(await api.getAll('/me/payments/'))
    db().mineLoaded = true
    commit()
    return updates
  }

  /** Favourites, preferences, payment records and reviews: read once per sign-in and after changes. */
  async function loadAccount() {
    const [favorites, preferences, payments, reviews] = await Promise.all([
      api.get('/me/favorites/'),
      api.get('/auth/me/preferences/'),
      api.getAll('/me/payments/'),
      api.get('/me/reviews/', { page_size: 100 }),
    ])
    setFavorites(favorites)
    db().preferences = preferences
    setPayments(payments)
    db().myReviews = reviews.results
    db().reviewable = reviews.reviewable_restaurant_ids
    commit()
  }

  /** GET /me/favorites/: saved restaurant ids, saved dish ids and the saved dishes. */
  function setFavorites(favorites) {
    db().favorites = favorites.restaurant_ids
    db().favoriteDishes = favorites.dish_ids ?? []
    db().savedDishes = (favorites.dishes ?? []).map((d) => ({ ...d, image: mediaUrl(d.image_url) }))
  }

  /** Payment records, with refunds as rows so balances match the restaurant's. */
  function setPayments(payments) {
    db().payments = payments
    db().refunds = payments.filter((p) => Number(p.refunded_amount) > 0).map((p) => ({ id: p.id, order_id: p.order_id, amount: p.refunded_amount }))
  }

  async function loadReviews(rid) {
    db().reviews[rid] = await api.getAll(`/public/restaurants/${rid}/reviews/`)
    commit()
    return db().reviews[rid]
  }

  /**
   * Dish search on the home page: there is no dish search endpoint, so the public menus of
   * up to MENU_SEARCH_LIMIT restaurants are read (a few at a time, once per visit).
   * `dishSearch.partial` says some restaurants were left out.
   */
  async function loadMenusForSearch() {
    const state = db().dishSearch
    if (state.loading || state.ready) return
    state.loading = true
    commit()
    const ids = db().restaurants.map((r) => r.id)
    const todo = ids.slice(0, MENU_SEARCH_LIMIT).filter((rid) => !db().menusLoaded[rid])
    try {
      for (let i = 0; i < todo.length; i += 4) await Promise.allSettled(todo.slice(i, i + 4).map((rid) => loadMenu(rid)))
      state.ready = true
      state.partial = ids.length > MENU_SEARCH_LIMIT
    } finally {
      state.loading = false
      commit()
    }
  }

  return {
    loadRestaurants,
    loadFeaturedDishes,
    loadMenu,
    loadMenusForSearch,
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
    /** Free times for moving a booking (its own table time counts as free). */
    loadRescheduleAvailability: async (id, date, partySize) => (await api.get(`/me/reservations/${id}/availability/`, { date, party_size: partySize })).slots,
    rescheduleReservation: async (id, changes) => {
      me()
      const res = await api.patch(`/me/reservations/${id}/`, changes)
      await loadMine()
      return res
    },
    /** Withdraw an order the restaurant has not accepted yet. */
    cancelMyOrder: async (id) => {
      me()
      await api.delete(`/me/orders/${id}/`)
      await loadMine()
    },
    loadReviews,
    postReview: async (rid, { rating, comment = '' }) => {
      me()
      const review = await api.post('/me/reviews/', { restaurant_id: rid, rating: Number(rating), comment })
      await Promise.all([loadAccount(), loadReviews(rid), loadRestaurants()])
      return review
    },
    deleteReview: async (review) => {
      me()
      await api.delete(`/me/reviews/${review.id}/`)
      await Promise.all([loadAccount(), loadReviews(review.restaurant_id), loadRestaurants()])
    },
    /** Pay my order with MTN MoMo: MTN sends an approval prompt to `phone`. */
    startMomoPayment: async (orderId, phone) => {
      me()
      return api.post(`/me/orders/${orderId}/momo/`, { phone })
    },
    /** This order's MoMo requests, newest first. A successful one is now a payment record. */
    loadMomoPayments: async (orderId) => {
      me()
      const requests = await api.get(`/me/orders/${orderId}/momo/`)
      if (requests.some((r) => r.status === 'successful')) {
        setPayments(await api.getAll('/me/payments/'))
        commit()
      }
      return requests
    },
    placeOrder: async (rid, { notes = '', items, reservation_id = null }) => {
      me()
      const order = await api.post('/me/orders/', { restaurant_id: rid, notes, reservation_id, items })
      await loadMine()
      return order
    },
    toggleFavorite: async (rid) => {
      me()
      const saved = db().favorites.includes(rid)
      if (saved) await api.delete(`/me/favorites/${rid}/`)
      else await api.put(`/me/favorites/${rid}/`)
      db().favorites = saved ? db().favorites.filter((x) => x !== rid) : [...db().favorites, rid]
      commit()
    },
    toggleFavoriteDish: async (itemId) => {
      me()
      const saved = db().favoriteDishes.includes(itemId)
      if (saved) await api.delete(`/me/favorite-dishes/${itemId}/`)
      else await api.put(`/me/favorite-dishes/${itemId}/`)
      db().favoriteDishes = saved ? db().favoriteDishes.filter((x) => x !== itemId) : [...db().favoriteDishes, itemId]
      db().savedDishes = db().savedDishes.filter((d) => d.id !== itemId)
      commit()
      // The list on the Favourites page needs the dish's restaurant, so it is read again.
      if (!saved) {
        setFavorites(await api.get('/me/favorites/'))
        commit()
      }
    },
    /** Favourite cuisines and notification choices (PATCH /auth/me/preferences/). */
    savePreferences: async ({ cuisines, notifications }) => {
      me()
      db().preferences = await api.patch('/auth/me/preferences/', { ...(cuisines ? { cuisines } : {}), ...(notifications ? { notifications } : {}) })
      commit()
      return db().preferences
    },
  }
}
