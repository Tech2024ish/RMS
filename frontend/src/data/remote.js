/*
 * API-backed data for the business workspace.
 * ---------------------------------------------------------------------------
 * Loaders read the Django API into a cache with the same collection shapes as
 * the original frontend data model, so the pure selectors in selectors.js and the
 * existing screens work unchanged. Actions send mutations to the API and then
 * re-read the affected collections, so what is shown is what PostgreSQL holds.
 * Nothing in this cache is written to localStorage.
 */
import { api, ApiError, clearTokens, downloadFile, mediaUrl, request, setTokens } from './api.js'
import { translate } from '../i18n/runtime.js'
import { weekdayName } from '../utils/format.js'

export const createRemoteDb = () => ({
  users: [],
  restaurants: [],
  memberships: [],
  tables: [],
  categories: [],
  items: [],
  reservations: [],
  orders: [],
  payments: [],
  refunds: [],
  inventory: [],
  movements: [],
  audit: [],
  security: [],
  /** rid → last activity fingerprint from GET /restaurants/:rid/activity/ */
  activity: {},
  /** rid → { loading, loaded, errors: {collection: message} } */
  status: {},
})

const ORDER_ACTIONS = { confirmed: 'confirm', preparing: 'prepare', ready: 'ready', served: 'serve', completed: 'complete' }

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]))
const replaceFor = (rows, rid, key, next) => [...rows.filter((r) => r[key] !== rid), ...next]

// Internal row keys (Monday = weekday 0, as in the API); shown with weekdayName().
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const hhmm = (t) => String(t ?? '').slice(0, 5)

/** API opening_hours [{weekday, opens_at, closes_at}] → the hours editor's rows; null when none are set. */
export function hoursFromApi(rows = []) {
  if (!rows.length) return null
  return WEEKDAYS.map((day, weekday) => {
    const h = rows.find((x) => x.weekday === weekday)
    return { day, open: Boolean(h), from: h ? hhmm(h.opens_at) : '12:00', to: h ? hhmm(h.closes_at) : '22:00' }
  })
}

/** "Mon–Fri 12:00–22:00 · Sat 12:00–23:30" style summary for listings. */
export function hoursSummary(rows = []) {
  if (!rows.length) return ''
  const groups = []
  for (const h of [...rows].sort((a, b) => a.weekday - b.weekday)) {
    const span = `${hhmm(h.opens_at)}–${hhmm(h.closes_at)}`
    const last = groups.at(-1)
    if (last && last.span === span && last.to === h.weekday - 1) last.to = h.weekday
    else groups.push({ from: h.weekday, to: h.weekday, span })
  }
  const short = (d) => weekdayName(d, 'short')
  return groups.map((g) => `${short(g.from)}${g.to > g.from ? `–${short(g.to)}` : ''} ${g.span}`).join(' · ')
}

/** The API restaurant in the shapes the screens use: `listing` (public page) and `settings` (service rules). */
export function mapRestaurant(r, me) {
  return {
    ...r,
    owner_id: r.role === 'owner' ? me?.id : (r.owner_id ?? null),
    listing: {
      cuisine: r.cuisine ?? '',
      price_level: r.price_level ?? 2,
      rating: r.rating ?? 0,
      review_count: r.review_count ?? 0,
      neighborhood: r.neighborhood ?? '',
      image: mediaUrl(r.image_url),
      accepts_reservations: r.accepts_reservations ?? true,
      // Worded when read, so the day names follow the interface language.
      get opening_hours() {
        return hoursSummary(r.opening_hours)
      },
      tags: r.tags ?? [],
    },
    settings: {
      hours: hoursFromApi(r.opening_hours),
      sitting: String(r.booking_duration_minutes ?? 120),
      autoConfirm: Boolean(r.auto_confirm_reservations),
      onlineOrders: r.accepts_online_orders ?? true,
      lateAfter: String(r.late_order_minutes ?? 30),
    },
  }
}

/** A pasted photo link without http(s):// gets https:// added, so "www.site.com/a.jpg" works. */
function normalizeLink(url) {
  const link = (url ?? '').trim()
  return link && !/^https?:\/\//i.test(link) ? `https://${link.replace(/^\/+/, '')}` : link
}

/** Screen-shaped restaurant changes → API fields (and the weekly hours, saved separately). */
function restaurantBody(current, fields) {
  const body = pick(fields, ['name', 'description', 'address', 'phone', 'is_active', 'currency'])
  const listing = fields.listing
  if (listing) {
    if ('cuisine' in listing) body.cuisine = listing.cuisine ?? ''
    if ('price_level' in listing) body.price_level = Number(listing.price_level)
    if ('neighborhood' in listing) body.neighborhood = listing.neighborhood ?? ''
    // The uploaded cover comes back as-is from the form; only a changed link is sent.
    if ('image' in listing && (listing.image ?? '') !== (current?.listing?.image ?? '')) body.image_url = normalizeLink(listing.image)
    if ('tags' in listing) body.tags = listing.tags ?? []
    if ('accepts_reservations' in listing) body.accepts_reservations = Boolean(listing.accepts_reservations)
  }
  const settings = fields.settings
  let hours = null
  if (settings) {
    if ('sitting' in settings) body.booking_duration_minutes = Number(settings.sitting)
    if ('autoConfirm' in settings) body.auto_confirm_reservations = Boolean(settings.autoConfirm)
    if ('onlineOrders' in settings) body.accepts_online_orders = Boolean(settings.onlineOrders)
    if ('lateAfter' in settings) body.late_order_minutes = Number(settings.lateAfter)
    if (settings.hours && JSON.stringify(settings.hours) !== JSON.stringify(current?.settings?.hours)) hours = settings.hours
  }
  // Only send what changed, so the audit log records real edits.
  for (const [key, value] of Object.entries(body)) if (JSON.stringify(current?.[key]) === JSON.stringify(value)) delete body[key]
  return { body, hours }
}

const hoursToApi = (hours) =>
  hours
    .map((h, weekday) => (h.open ? { weekday, opens_at: h.from, closes_at: h.to } : null))
    .filter(Boolean)

/** Walk-in guest details travel in reservation notes: the API records the signed-in user as customer. */
const GUEST = /^Guest: (.+?)(?: \(([^)]*)\))?(?: — ([\s\S]*))?$/
function mapReservation(r) {
  const m = GUEST.exec(r.notes ?? '')
  return m ? { ...r, guest_name: m[1], guest_phone: m[2] ?? '', notes: m[3] ?? '' } : { ...r, guest_name: '', guest_phone: '' }
}
function reservationNotes({ guest_name, guest_phone, notes }) {
  if (!guest_name) return notes ?? ''
  return `Guest: ${guest_name}${guest_phone ? ` (${guest_phone})` : ''}${notes ? ` — ${notes}` : ''}`
}

/** Customers who booked or ordered, so screens can show their name (API field `customer`). */
const customersOf = (rows) => rows.filter((r) => r.customer).map((r) => ({ id: r.customer_id, email: r.customer.email, first_name: r.customer.name }))

function upsertUsers(db, users) {
  for (const u of users) {
    if (!u?.id) continue
    const existing = db.users.find((x) => x.id === u.id)
    if (existing) Object.assign(existing, Object.fromEntries(Object.entries(u).filter(([, v]) => v)))
    else db.users.push({ first_name: '', last_name: '', kind: 'business', is_active: true, ...u })
  }
}

export function createRemoteActions(getDb, getMe, commit, setApiSession) {
  const db = getDb
  const me = () => getMe()
  const roleOf = (rid) => db().restaurants.find((r) => r.id === rid)?.role ?? null
  const leader = (rid) => ['owner', 'manager'].includes(roleOf(rid))
  const ridOf = (collection, id, key = 'restaurant_id') => {
    const row = db()[collection].find((x) => x.id === Number(id))
    if (!row) throw new ApiError(404, { detail: translate('ui.errors.recordGone') })
    return row[key]
  }

  // -- loaders -----------------------------------------------------------------

  async function loadWorkspaces() {
    const rows = await api.getAll('/restaurants/workspaces/')
    const user = me()
    db().restaurants = rows.map((r) => mapRestaurant(r, user))
    // The signed-in user's own role row per restaurant; team rows are added by loadMembers.
    db().memberships = [
      ...db().memberships.filter((m) => m.user_id !== user.id && db().restaurants.some((r) => r.id === m.restaurant_id)),
      ...rows.map((r) => ({ id: `me-${r.id}`, restaurant_id: r.id, user_id: user.id, email: user.email, role: r.role })),
    ]
    commit()
    return db().restaurants
  }

  async function loadTables(rid) {
    db().tables = replaceFor(db().tables, rid, 'restaurant_id', await api.get(`/restaurants/${rid}/tables/`))
  }

  async function loadMenu(rid) {
    let categories
    let items
    if (roleOf(rid) === 'owner') {
      categories = await api.getAll('/menu/categories/', { restaurant: rid })
      items = await api.getAll('/menu/items/', { restaurant: rid })
    } else {
      // Menu management is owner-only; the team reads the public menu (active, available dishes).
      const menu = await api.get(`/restaurants/${rid}/menu/`)
      categories = menu.categories.map((c) => ({ id: c.id, restaurant: rid, name: c.name, description: c.description, position: c.position, is_active: true }))
      items = menu.categories.flatMap((c) => c.items.map((i) => ({ ...i, category: c.id })))
    }
    items = items.map((i) => ({ ...i, image: mediaUrl(i.image_url) }))
    const ids = new Set(db().categories.filter((c) => c.restaurant === rid).map((c) => c.id))
    db().categories = [...db().categories.filter((c) => c.restaurant !== rid), ...categories]
    db().items = [...db().items.filter((i) => !ids.has(i.category) && !categories.some((c) => c.id === i.category)), ...items]
  }

  async function loadReservations(rid) {
    const rows = await api.getAll(`/restaurants/${rid}/reservations/`)
    db().reservations = replaceFor(db().reservations, rid, 'restaurant_id', rows.map(mapReservation))
    upsertUsers(db(), customersOf(rows))
  }

  async function loadOrderPayments(rid, orderId) {
    const rows = await api.getAll(`/restaurants/${rid}/orders/${orderId}/payments/`)
    db().payments = [...db().payments.filter((p) => p.order_id !== orderId), ...rows]
  }

  async function loadOrders(rid) {
    const orders = await api.getAll(`/restaurants/${rid}/orders/`)
    db().orders = replaceFor(db().orders, rid, 'restaurant_id', orders)
    upsertUsers(db(), customersOf(orders))
    // Payment records are readable by owners and managers only.
    if (leader(rid)) await loadPayments(rid)
  }

  async function loadPayments(rid) {
    const [payments, refunds] = await Promise.all([api.getAll(`/restaurants/${rid}/payments/`), api.getAll(`/restaurants/${rid}/refunds/`)])
    db().payments = replaceFor(db().payments, rid, 'restaurant_id', payments)
    db().refunds = replaceFor(db().refunds, rid, 'restaurant_id', refunds)
  }

  const sameStamp = (a, b) => a?.count === b?.count && a?.latest === b?.latest

  /**
   * Live updates: compares the restaurant's activity fingerprint with the last
   * one seen and reloads only the collections that changed. Returns how many
   * orders and reservations arrived since the previous poll.
   */
  async function pollActivity(rid) {
    const next = await api.get(`/restaurants/${rid}/activity/`)
    const prev = db().activity[rid]
    db().activity[rid] = next
    if (!prev) return { newOrders: 0, newReservations: 0 }
    const jobs = []
    if (!sameStamp(prev.orders, next.orders)) jobs.push(loadOrders(rid))
    else if (next.payments && !sameStamp(prev.payments, next.payments)) jobs.push(loadPayments(rid))
    if (!sameStamp(prev.reservations, next.reservations)) jobs.push(loadReservations(rid))
    if (jobs.length) {
      await Promise.all(jobs)
      commit()
    }
    return {
      newOrders: Math.max(0, next.orders.count - prev.orders.count),
      newReservations: Math.max(0, next.reservations.count - prev.reservations.count),
    }
  }

  async function loadOrder(rid, orderId) {
    const order = await api.get(`/restaurants/${rid}/orders/${orderId}/`)
    db().orders = [...db().orders.filter((o) => o.id !== order.id), order]
    if (leader(rid)) {
      await loadOrderPayments(rid, order.id)
      const refunds = await api.getAll(`/restaurants/${rid}/orders/${order.id}/refunds/`)
      db().refunds = [...db().refunds.filter((x) => x.order_id !== order.id), ...refunds]
    }
    return order
  }

  async function loadItemMovements(rid, itemId) {
    const rows = await api.getAll(`/restaurants/${rid}/inventory/items/${itemId}/movements/`)
    db().movements = [...db().movements.filter((m) => m.item_id !== itemId), ...rows]
  }

  async function loadInventory(rid) {
    const items = await api.getAll(`/restaurants/${rid}/inventory/items/`)
    db().inventory = replaceFor(db().inventory, rid, 'restaurant_id', items)
    const lists = await Promise.all(items.map((i) => api.getAll(`/restaurants/${rid}/inventory/items/${i.id}/movements/`)))
    db().movements = replaceFor(db().movements, rid, 'restaurant_id', lists.flat())
  }

  /** Stock and the menu: dishes linked to stock sell out with it and may show its photo. */
  async function loadStock(rid) {
    await Promise.all([loadInventory(rid), loadMenu(rid)])
  }

  async function loadMembers(rid) {
    const rows = await api.get(`/restaurants/${rid}/members/`)
    const user = me()
    const team = rows.map((m) => ({ ...m, restaurant_id: rid }))
    const mine = team.some((m) => m.user_id === user.id) ? [] : [{ id: `me-${rid}`, restaurant_id: rid, user_id: user.id, email: user.email, role: roleOf(rid) }]
    db().memberships = [...db().memberships.filter((m) => m.restaurant_id !== rid), ...mine, ...team]
    upsertUsers(db(), team.map((m) => ({ id: m.user_id, email: m.email })))
  }

  async function loadAudit(rid) {
    const rows = await api.getAll(`/restaurants/${rid}/audit-events/`)
    db().audit = replaceFor(db().audit, rid, 'restaurant_id', rows.map((e) => ({ ...e, restaurant_id: rid })))
    upsertUsers(db(), rows.map((e) => ({ id: e.actor_id, email: e.actor_email, first_name: e.actor_first_name, last_name: e.actor_last_name })))
  }

  /** Loads everything the signed-in role may read for one restaurant. Partial failures are reported per collection. */
  async function loadRestaurant(rid) {
    if (!rid) return
    const status = (db().status[rid] = { ...(db().status[rid] ?? {}), loading: true, errors: {} })
    commit()
    // Take the fingerprint first, so anything that changes during the load shows up on the next poll.
    try {
      db().activity[rid] = await api.get(`/restaurants/${rid}/activity/`)
    } catch {
      delete db().activity[rid]
    }
    const jobs = {
      tables: loadTables,
      menu: loadMenu,
      reservations: loadReservations,
      orders: loadOrders,
      inventory: loadInventory,
      ...(leader(rid) ? { members: loadMembers, audit: loadAudit } : {}),
    }
    const results = await Promise.allSettled(Object.values(jobs).map((fn) => fn(rid)))
    Object.keys(jobs).forEach((key, i) => {
      if (results[i].status === 'rejected') status.errors[key] = results[i].reason?.message ?? translate('ui.errors.loadFailed')
    })
    status.loading = false
    status.loaded = true
    commit()
  }

  // -- actions -------------------------------------------------------------------

  const reload = async (fn) => {
    await fn()
    commit()
  }

  return {
    loadWorkspaces,
    loadRestaurant,
    pollActivity,

    // identity — /auth/*
    login: async (email, password, experience, remember = true, otp = '') => {
      const tokens = await request('POST', '/auth/token/', { body: { email: String(email).trim().toLowerCase(), password, ...(otp ? { otp } : {}) }, auth: false })
      setTokens(tokens, remember)
      const user = await api.get('/auth/me/')
      setApiSession(user, experience)
      return user
    },
    /** "Continue with Google": exchanges a Google ID token for an RMS session (signs up if new). */
    signInWithGoogle: async (credential, experience, otp = '') => {
      const { access, refresh, created } = await request('POST', '/auth/google/', { body: { credential, ...(otp ? { otp } : {}) }, auth: false })
      setTokens({ access, refresh }, true)
      const user = await api.get('/auth/me/')
      setApiSession(user, experience)
      return { user, created }
    },
    /**
     * Creates the account. When the platform requires a confirmed email (the default), no
     * session starts yet: returns { verificationRequired: true, email } and the screen asks
     * for the 6-digit code (verifyEmailCode). Otherwise signs in and returns the user.
     */
    /** Confirms the email with the emailed code; signs in unless the account uses two-step verification. */
    verifyEmailCode: async (email, code, experience) => {
      const { user, access, refresh } = await request('POST', '/auth/verify-email/code/', { body: { email, code }, auth: false })
      if (!access) return { user, signedIn: false }
      setTokens({ access, refresh }, true)
      setApiSession(await api.get('/auth/me/'), experience)
      return { user, signedIn: true }
    },
    resendEmailCode: (email) => request('POST', '/auth/verify-email/resend/', { body: { email }, auth: false }),
    register: async ({ email, password, password_confirm, first_name = '', last_name = '', kind = 'business' }) => {
      const created = await request('POST', '/auth/register/', { body: { email, password, password_confirm, first_name, last_name }, auth: false })
      if (created.verification_required) return { verificationRequired: true, email: created.email }
      const tokens = await request('POST', '/auth/token/', { body: { email, password }, auth: false })
      setTokens(tokens, false)
      const user = await api.get('/auth/me/')
      setApiSession(user, kind === 'customer' ? 'customer' : 'business')
      return user
    },
    updateProfile: async (fields) => {
      const user = await api.patch('/auth/me/', pick(fields, ['first_name', 'last_name', 'phone', 'email', 'current_password']))
      setApiSession(user)
      return user
    },
    loadPreferences: () => api.get('/auth/me/preferences/'),
    savePreferences: (prefs) => api.patch('/auth/me/preferences/', prefs),
    /** Signs out every other browser and device; this one keeps working with fresh tokens. */
    revokeOtherSessions: async () => {
      setTokens(await api.post('/auth/sessions/revoke/'))
    },
    requestEmailVerification: () => api.post('/auth/verify-email/request/'),
    confirmEmailVerification: async (uid, token) => {
      const user = await request('POST', '/auth/verify-email/confirm/', { body: { uid, token }, auth: false })
      if (me()?.id === user.id) setApiSession(user)
      return user
    },
    startTwoFactor: () => api.post('/auth/2fa/setup/'),
    enableTwoFactor: async (code) => {
      setApiSession(await api.post('/auth/2fa/enable/', { code }))
    },
    disableTwoFactor: async ({ password, code }) => {
      setApiSession(await api.post('/auth/2fa/disable/', { password, code }))
    },
    changePassword: async ({ current_password, new_password, new_password_confirm }) => {
      await api.post('/auth/change-password/', { current_password, new_password, new_password_confirm })
      // The backend revokes outstanding refresh tokens; sign in again with the new password.
      clearTokens()
      setApiSession(null)
    },

    // restaurants — /restaurants/
    createRestaurant: async (fields) => {
      const body = pick(fields, ['name', 'description', 'address', 'phone', 'cuisine', 'accepts_reservations', 'tags', 'currency'])
      if (fields.city) body.neighborhood = fields.city
      if (fields.settings?.onlineOrders !== undefined) body.accepts_online_orders = Boolean(fields.settings.onlineOrders)
      const r = await api.post('/restaurants/', body)
      if (fields.settings?.hours) await api.put(`/restaurants/${r.id}/opening-hours/`, { days: hoursToApi(fields.settings.hours) })
      for (let n = 1; n <= (fields.table_count ?? 0); n++) {
        await api.post(`/restaurants/${r.id}/tables/`, { table_number: n, capacity: 4, status: 'available' })
      }
      await loadWorkspaces()
      return db().restaurants.find((x) => x.id === r.id)
    },
    uploadCover: async (rid, file) => {
      const form = new FormData()
      form.append('image', file)
      await api.upload(`/restaurants/${rid}/cover/`, form)
      await loadWorkspaces()
    },
    removeCover: async (rid) => {
      await api.delete(`/restaurants/${rid}/cover/`)
      await loadWorkspaces()
    },
    updateRestaurant: async (rid, fields) => {
      const current = db().restaurants.find((r) => r.id === rid)
      const { body, hours } = restaurantBody(current, fields)
      if (Object.keys(body).length) await api.patch(`/restaurants/${rid}/`, body)
      if (hours) await api.put(`/restaurants/${rid}/opening-hours/`, { days: hoursToApi(hours) })
      await loadWorkspaces()
    },

    // members — /restaurants/:rid/members/
    addMember: async (rid, { email, role }) => {
      const m = await api.post(`/restaurants/${rid}/members/`, { email, role })
      await reload(() => loadMembers(rid))
      return m
    },
    changeMemberRole: async (mid, role) => {
      const rid = ridOf('memberships', mid)
      await api.patch(`/restaurants/${rid}/members/${mid}/`, { role })
      await reload(() => loadMembers(rid))
    },
    removeMember: async (mid) => {
      const rid = ridOf('memberships', mid)
      await api.delete(`/restaurants/${rid}/members/${mid}/`)
      await reload(() => loadMembers(rid))
    },

    // tables — /restaurants/:rid/tables/
    createTable: async (rid, values) => {
      const t = await api.post(`/restaurants/${rid}/tables/`, { table_number: Number(values.table_number), capacity: Number(values.capacity), status: values.status ?? 'available' })
      await reload(() => loadTables(rid))
      return t
    },
    updateTable: async (tid, fields) => {
      const rid = ridOf('tables', tid)
      const body = pick(fields, ['table_number', 'capacity', 'status'])
      if (body.table_number !== undefined) body.table_number = Number(body.table_number)
      if (body.capacity !== undefined) body.capacity = Number(body.capacity)
      const t = await api.patch(`/restaurants/${rid}/tables/${tid}/`, body)
      await reload(() => loadTables(rid))
      return t
    },
    deleteTable: async (tid) => {
      const rid = ridOf('tables', tid)
      await api.delete(`/restaurants/${rid}/tables/${tid}/`)
      await reload(() => loadTables(rid))
    },

    // menu — /menu/categories/, /menu/items/
    saveCategory: async (rid, fields, id) => {
      const body = pick(fields, ['name', 'description', 'position', 'is_active'])
      let c
      if (id) c = await api.patch(`/menu/categories/${id}/`, body)
      else {
        const position = body.position ?? Math.max(-1, ...db().categories.filter((x) => x.restaurant === rid).map((x) => x.position)) + 1
        c = await api.post('/menu/categories/', { restaurant: rid, description: '', is_active: true, ...body, position })
      }
      await reload(() => loadMenu(rid))
      return c
    },
    deleteCategory: async (id) => {
      const rid = ridOf('categories', id, 'restaurant')
      await api.delete(`/menu/categories/${id}/`)
      await reload(() => loadMenu(rid))
    },
    saveItem: async (fields, id) => {
      const body = pick(fields, ['category', 'name', 'description', 'price', 'is_available', 'ingredients', 'ingredient_amounts'])
      // Amounts per serving win over bare ids (which keep the amounts already saved).
      if (body.ingredient_amounts) {
        body.ingredient_amounts = body.ingredient_amounts.map(({ id, quantity }) => ({ id, quantity: String(quantity) }))
        delete body.ingredients
      }
      if (body.category !== undefined) body.category = Number(body.category)
      if (body.price !== undefined) body.price = Number(body.price).toFixed(2)
      const item = id ? await api.patch(`/menu/items/${id}/`, body) : await api.post('/menu/items/', body)
      await reload(() => loadMenu(ridOf('categories', item.category, 'restaurant')))
      return item
    },
    /** Track a dish as a stock item of the same name (POST /menu/items/:id/track-stock/). */
    trackItemInStock: async (id, { unit, quantity, reorder_level }) => {
      const rid = ridOf('categories', ridOf('items', id, 'category'), 'restaurant')
      const body = { unit }
      if (quantity !== '' && quantity != null) body.quantity = String(quantity)
      if (reorder_level !== '' && reorder_level != null) body.reorder_level = String(reorder_level)
      const item = await api.post(`/menu/items/${id}/track-stock/`, body)
      await reload(() => loadStock(rid))
      return item
    },
    uploadItemPhoto: async (id, file) => {
      const rid = ridOf('categories', ridOf('items', id, 'category'), 'restaurant')
      const form = new FormData()
      form.append('image', file)
      await api.upload(`/menu/items/${id}/photo/`, form)
      await reload(() => loadMenu(rid))
    },
    linkItemPhoto: async (id, url) => {
      const rid = ridOf('categories', ridOf('items', id, 'category'), 'restaurant')
      await api.post(`/menu/items/${id}/photo/`, { url: normalizeLink(url) })
      await reload(() => loadMenu(rid))
    },
    removeItemPhoto: async (id) => {
      const rid = ridOf('categories', ridOf('items', id, 'category'), 'restaurant')
      await api.delete(`/menu/items/${id}/photo/`)
      await reload(() => loadMenu(rid))
    },
    deleteItem: async (id) => {
      const category = ridOf('items', id, 'category')
      const rid = ridOf('categories', category, 'restaurant')
      await api.delete(`/menu/items/${id}/`)
      await reload(() => loadMenu(rid))
    },

    // reservations — /restaurants/:rid/reservations/
    createReservation: async (rid, body) => {
      const res = await api.post(`/restaurants/${rid}/reservations/`, {
        ...pick(body, ['table_id', 'reservation_date', 'start_time', 'end_time', 'party_size']),
        notes: reservationNotes(body),
      })
      await reload(() => loadReservations(rid))
      return mapReservation(res)
    },
    updateReservation: async (id, body) => {
      const rid = ridOf('reservations', id)
      const current = db().reservations.find((r) => r.id === Number(id))
      if (body.status === 'cancelled' && Object.keys(body).length === 1) await api.delete(`/restaurants/${rid}/reservations/${id}/`)
      else {
        const patch = pick(body, ['table_id', 'reservation_date', 'start_time', 'end_time', 'party_size', 'status'])
        if ('notes' in body || 'guest_name' in body) patch.notes = reservationNotes({ ...current, ...body })
        await api.patch(`/restaurants/${rid}/reservations/${id}/`, patch)
      }
      await reload(() => loadReservations(rid))
      return db().reservations.find((r) => r.id === Number(id))
    },

    // orders — /restaurants/:rid/orders/
    createOrder: async (rid, { table_id = null, reservation_id = null, notes = '', items }) => {
      const order = await api.post(`/restaurants/${rid}/orders/`, {
        table_id: table_id ? Number(table_id) : null,
        reservation_id: reservation_id || null,
        notes,
        items: items.map(({ menu_item_id, quantity }) => ({ menu_item_id, quantity })),
      })
      await reload(() => loadOrder(rid, order.id))
      return order
    },
    transitionOrder: async (oid, target) => {
      const rid = ridOf('orders', oid)
      if (target === 'cancelled') await api.delete(`/restaurants/${rid}/orders/${oid}/`)
      else {
        const action = ORDER_ACTIONS[target]
        if (!action) throw new ApiError(400, { status: `Unknown order status ${target}.` })
        await api.post(`/restaurants/${rid}/orders/${oid}/${action}/`)
      }
      let order
      await reload(async () => (order = await loadOrder(rid, Number(oid))))
      return order
    },

    // payments — /restaurants/:rid/orders/:oid/payments/
    recordPayment: async (oid, { amount, payment_method, reference = '', idempotency_key }) => {
      const rid = ridOf('orders', oid)
      const p = await api.post(`/restaurants/${rid}/orders/${oid}/payments/`, {
        amount: Number(amount).toFixed(2),
        payment_method,
        reference,
        idempotency_key: idempotency_key ?? crypto.randomUUID(),
      })
      await reload(() => loadOrder(rid, Number(oid)))
      return p
    },

    // refunds — /restaurants/:rid/orders/:oid/refunds/ (owners and managers)
    recordRefund: async (oid, { payment_id, amount, reason, idempotency_key }) => {
      const rid = ridOf('orders', oid)
      const refund = await api.post(`/restaurants/${rid}/orders/${oid}/refunds/`, {
        payment_id: Number(payment_id),
        amount: Number(amount).toFixed(2),
        reason,
        idempotency_key: idempotency_key ?? crypto.randomUUID(),
      })
      await reload(() => loadOrder(rid, Number(oid)))
      return refund
    },

    // order items — only while pending or confirmed and before any payment
    addOrderItem: async (oid, { menu_item_id, quantity = 1 }) => {
      const rid = ridOf('orders', oid)
      await api.post(`/restaurants/${rid}/orders/${oid}/items/`, { menu_item_id: Number(menu_item_id), quantity: Number(quantity) })
      await reload(() => loadOrder(rid, Number(oid)))
    },
    updateOrderItem: async (oid, itemId, quantity) => {
      const rid = ridOf('orders', oid)
      await api.patch(`/restaurants/${rid}/orders/${oid}/items/${itemId}/`, { quantity: Number(quantity) })
      await reload(() => loadOrder(rid, Number(oid)))
    },
    removeOrderItem: async (oid, itemId) => {
      const rid = ridOf('orders', oid)
      await api.delete(`/restaurants/${rid}/orders/${oid}/items/${itemId}/`)
      await reload(() => loadOrder(rid, Number(oid)))
    },

    // reports — server-side CSV files
    exportReport: (rid, report, query) => downloadFile(`/restaurants/${rid}/${report}/export/`, query, `${report.replace('/', '-')}.csv`),

    // inventory — /restaurants/:rid/inventory/items/
    saveInventoryItem: async (rid, fields, id) => {
      const body = pick(fields, ['name', 'unit', 'is_active', 'reorder_level'])
      if (body.reorder_level === '') body.reorder_level = null
      else if (body.reorder_level !== undefined && body.reorder_level !== null) body.reorder_level = Number(body.reorder_level).toFixed(3)
      const item = id ? await api.patch(`/restaurants/${rid}/inventory/items/${id}/`, body) : await api.post(`/restaurants/${rid}/inventory/items/`, body)
      await reload(() => loadStock(rid))
      return item
    },
    // Inventory photos: an uploaded file or a link the server downloads; served to the team only.
    uploadInventoryPhoto: async (itemId, file) => {
      const rid = ridOf('inventory', itemId)
      const form = new FormData()
      form.append('image', file)
      await api.upload(`/restaurants/${rid}/inventory/items/${itemId}/photo/`, form)
      await reload(() => loadStock(rid))
    },
    linkInventoryPhoto: async (itemId, url) => {
      const rid = ridOf('inventory', itemId)
      await api.post(`/restaurants/${rid}/inventory/items/${itemId}/photo/`, { url: normalizeLink(url) })
      await reload(() => loadStock(rid))
    },
    removeInventoryPhoto: async (itemId) => {
      const rid = ridOf('inventory', itemId)
      await api.delete(`/restaurants/${rid}/inventory/items/${itemId}/photo/`)
      await reload(() => loadStock(rid))
    },
    recordMovement: async (itemId, { movement_type, quantity_delta, reference = '', notes = '' }) => {
      const rid = ridOf('inventory', itemId)
      const m = await api.post(`/restaurants/${rid}/inventory/items/${itemId}/movements/`, {
        movement_type,
        quantity_delta: Number(quantity_delta).toFixed(3),
        reference,
        notes,
      })
      await reload(async () => {
        await loadItemMovements(rid, Number(itemId))
        const item = await api.get(`/restaurants/${rid}/inventory/items/${itemId}/`)
        db().inventory = [...db().inventory.filter((i) => i.id !== item.id), item]
        await loadMenu(rid)
      })
      return m
    },
  }
}
