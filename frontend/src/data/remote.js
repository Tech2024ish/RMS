/*
 * API-backed data for the business workspace.
 * ---------------------------------------------------------------------------
 * Loaders read the Django API into a cache with the same collection shapes as
 * the demo database (seed.js), so the pure selectors in selectors.js and the
 * existing screens work unchanged. Actions send mutations to the API and then
 * re-read the affected collections, so what is shown is what PostgreSQL holds.
 * Nothing in this cache is written to localStorage.
 */
import { api, ApiError, clearTokens, request, setTokens } from './api.js'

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
  inventory: [],
  movements: [],
  audit: [],
  security: [],
  /** rid → { loading, loaded, errors: {collection: message} } */
  status: {},
})

const ORDER_ACTIONS = { confirmed: 'confirm', preparing: 'prepare', ready: 'ready', served: 'serve', completed: 'complete' }

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]))
const replaceFor = (rows, rid, key, next) => [...rows.filter((r) => r[key] !== rid), ...next]

const LISTING_DEFAULTS = { cuisine: '', price_level: 2, rating: 0, review_count: 0, neighborhood: '', image: '', accepts_reservations: true, opening_hours: '', tags: [] }

function mapRestaurant(r, me) {
  return { ...r, owner_id: r.role === 'owner' ? me.id : null, review_state: 'approved', listing: { ...LISTING_DEFAULTS }, settings: {} }
}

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
    if (!row) throw new ApiError(404, { detail: 'This record no longer exists. Refresh the page.' })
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
      items = menu.categories.flatMap((c) => c.items.map((i) => ({ ...i, category: c.id, is_available: true })))
    }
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
    if (!leader(rid)) return
    // Payments are exposed per order; the API has no restaurant-wide payment list.
    const lists = await Promise.all(orders.map((o) => api.getAll(`/restaurants/${rid}/orders/${o.id}/payments/`)))
    db().payments = replaceFor(db().payments, rid, 'restaurant_id', lists.flat())
  }

  async function loadOrder(rid, orderId) {
    const order = await api.get(`/restaurants/${rid}/orders/${orderId}/`)
    db().orders = [...db().orders.filter((o) => o.id !== order.id), order]
    if (leader(rid)) await loadOrderPayments(rid, order.id)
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
      if (results[i].status === 'rejected') status.errors[key] = results[i].reason?.message ?? 'Could not load.'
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

    // identity — /auth/*
    login: async (email, password, experience, remember = true) => {
      const tokens = await request('POST', '/auth/token/', { body: { email: String(email).trim().toLowerCase(), password }, auth: false })
      setTokens(tokens, remember)
      const user = await api.get('/auth/me/')
      setApiSession(user, experience)
      return user
    },
    register: async ({ email, password, first_name = '', last_name = '', kind = 'business' }) => {
      await request('POST', '/auth/register/', { body: { email, password, first_name, last_name }, auth: false })
      const tokens = await request('POST', '/auth/token/', { body: { email, password }, auth: false })
      setTokens(tokens, false)
      const user = await api.get('/auth/me/')
      setApiSession(user, kind === 'customer' ? 'customer' : 'business')
      return user
    },
    updateProfile: async () => {
      throw new ApiError(405, { detail: 'Profile editing is not available yet: the API exposes the profile read-only.' })
    },
    changePassword: async ({ current_password, new_password }) => {
      await api.post('/auth/change-password/', { current_password, new_password })
      // The backend revokes outstanding refresh tokens; sign in again with the new password.
      clearTokens()
      setApiSession(null)
    },

    // restaurants — /restaurants/
    createRestaurant: async (fields) => {
      const r = await api.post('/restaurants/', pick(fields, ['name', 'description', 'address', 'phone']))
      for (let n = 1; n <= (fields.table_count ?? 0); n++) {
        await api.post(`/restaurants/${r.id}/tables/`, { table_number: n, capacity: 4, status: 'available' })
      }
      await loadWorkspaces()
      return db().restaurants.find((x) => x.id === r.id)
    },
    updateRestaurant: async (rid, fields) => {
      const body = pick(fields, ['name', 'description', 'address', 'phone', 'is_active'])
      if (!Object.keys(body).length) throw new ApiError(405, { detail: 'This setting is not stored by the server yet, so it was not saved.' })
      await api.patch(`/restaurants/${rid}/`, body)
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
      const body = pick(fields, ['category', 'name', 'description', 'price', 'is_available'])
      if (body.category !== undefined) body.category = Number(body.category)
      if (body.price !== undefined) body.price = Number(body.price).toFixed(2)
      const item = id ? await api.patch(`/menu/items/${id}/`, body) : await api.post('/menu/items/', body)
      await reload(() => loadMenu(ridOf('categories', item.category, 'restaurant')))
      return item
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

    // inventory — /restaurants/:rid/inventory/items/
    saveInventoryItem: async (rid, fields, id) => {
      const body = pick(fields, ['name', 'unit', 'is_active'])
      const item = id ? await api.patch(`/restaurants/${rid}/inventory/items/${id}/`, body) : await api.post(`/restaurants/${rid}/inventory/items/`, body)
      await reload(() => loadInventory(rid))
      return item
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
      })
      return m
    },
  }
}
