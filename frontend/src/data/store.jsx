/*
 * Data store
 * ---------------------------------------------------------------------------
 * All reads go through `useData()` + the pure functions in selectors.js, and
 * all writes go through the actions below.
 *
 * The business workspace (/app) and the customer area (/eat) are connected to
 * the Django API with JWT auth: the business `db` is the API cache from
 * remote.js, and CustomerDataScope swaps in the customer cache from customer.js.
 * Only the platform admin (/admin) preview has no backend endpoints yet; it
 * still runs on the local demo database below and is labelled as demo data.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, clearTokens, hasStoredSession, onSessionExpired, refreshAccessToken, request, api } from './api'
import { createRemoteActions, createRemoteDb } from './remote'
import { createCustomerActions, createCustomerDb, readPrefs } from './customer'
import { toNumber } from '../utils/format'
import { createSeed, DB_VERSION } from './seed'
import { availability, balanceOf, categoryRestaurant, ORDER_TRANSITIONS, paymentSummary, roleIn } from './selectors'
import { allows } from '../config/permissions'

const DB_KEY = 'ros.demo-db'
const SESSION_KEY = 'ros.session'

export class ValidationError extends Error {
  constructor(fields, status) {
    super(fields.detail ?? Object.values(fields)[0])
    this.fields = fields
    this.status = status
  }
}

const fail = (fields) => {
  throw new ValidationError(fields)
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
    /* storage full or blocked: the demo keeps working in memory */
  }
}

function loadDb() {
  const saved = read(DB_KEY)
  return saved?.version === DB_VERSION ? saved : createSeed()
}

const DataContext = createContext(null)

// The demo database lives at module scope: it is mutable application state,
// and React only needs `version` to know when to re-read it.
let database = null
const getDb = () => (database ??= loadDb())

// The API cache is never persisted: it is re-read from the server on load.
let remote = createRemoteDb()
let customerDb = createCustomerDb()

const EXPERIENCE_KEY = 'rms.experience'

/** Demo sessions remain only for the admin preview; teams and customers use the API. */
function readDemoSession() {
  const saved = read(SESSION_KEY)
  return saved && saved.experience === 'admin' ? saved : null
}

export function DataProvider({ children }) {
  const [version, setVersion] = useState(0)
  const [session, setSession] = useState(readDemoSession)
  const [apiUser, setApiUser] = useState(null)
  const [booting, setBooting] = useState(hasStoredSession)
  const [sessionNotice, setSessionNotice] = useState('')
  const apiUserRef = useRef(null)

  const commit = useCallback(() => {
    write(DB_KEY, getDb())
    setVersion((v) => v + 1)
  }, [])

  const refresh = useCallback(() => setVersion((v) => v + 1), [])

  /** Signs the API user in (user object) or out (null) of the business workspace. */
  const setApiSession = useCallback((user, experience = 'business') => {
    apiUserRef.current = user ? { ...user, kind: 'business', is_active: true } : null
    if (!user) {
      remote = createRemoteDb()
      customerDb = createCustomerDb()
      write(EXPERIENCE_KEY, null)
      setApiUser(null)
      setSession((s) => (s?.mode === 'api' ? null : s))
      return
    }
    remote.users = [apiUserRef.current, ...remote.users.filter((u) => u.id !== user.id)]
    write(SESSION_KEY, null)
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
        const experience = read(EXPERIENCE_KEY) === 'customer' ? 'customer' : 'business'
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

  useEffect(
    () =>
      onSessionExpired(() => {
        setApiSession(null)
        setSessionNotice('Your session expired. Please sign in again.')
      }),
    [setApiSession],
  )

  const actions = useMemo(() => {
    const db = getDb
    const now = () => new Date().toISOString()
    const nextId = () => ++db().seq
    const me = () => db().users.find((u) => u.id === session?.userId)

    const audit = (restaurant_id, action, resource_type, resource_id, metadata = {}) => {
      const actor = me()
      db().audit.unshift({
        id: nextId(),
        restaurant_id,
        actor_id: actor?.id ?? null,
        actor_email: actor?.email ?? null,
        actor_first_name: actor?.first_name ?? null,
        actor_last_name: actor?.last_name ?? null,
        action,
        resource_type,
        resource_id: String(resource_id),
        created_at: now(),
        metadata,
      })
    }

    /** Rejects like the API's 403/404 when the signed-in member's role lacks `permission` here. */
    const guard = (rid, permission) => {
      if (!allows(roleIn(db(), me()?.id, Number(rid)), permission)) fail({ detail: 'Your role does not allow this action. Ask a manager or the restaurant owner.' })
    }

    const find = (collection, id) => {
      const row = db()[collection].find((x) => x.id === Number(id))
      if (!row) fail({ detail: 'This record no longer exists.' })
      return row
    }

    const recalc = (order) => {
      const total = order.items.reduce((s, i) => s + toNumber(i.line_total), 0).toFixed(2)
      order.subtotal = total
      order.total = total
      order.updated_at = now()
    }

    const buildOrder = (rid, { table_id = null, reservation_id = null, notes = '', items }, customerId) => {
      if (!items?.length) fail({ items: 'Add at least one item.' })
      const created = now()
      const order = {
        id: nextId(),
        restaurant_id: rid,
        table_id: table_id ? Number(table_id) : null,
        reservation_id,
        customer_id: customerId,
        status: 'pending',
        notes,
        subtotal: '0.00',
        total: '0.00',
        created_at: created,
        updated_at: created,
        items: items.map(({ menu_item_id, quantity }) => {
          const mi = db().items.find((i) => i.id === menu_item_id)
          if (!mi || categoryRestaurant(db(), mi.category) !== rid) fail({ items: 'A dish does not belong to this restaurant.' })
          if (!mi.is_available) fail({ items: `${mi.name} is currently unavailable.` })
          return {
            id: nextId(),
            menu_item_id: mi.id,
            item_name: mi.name,
            unit_price: mi.price,
            quantity,
            line_total: (toNumber(mi.price) * quantity).toFixed(2),
            created_at: created,
            updated_at: created,
          }
        }),
      }
      recalc(order)
      db().orders.push(order)
      return order
    }

    const validateReservation = (rid, body, existing) => {
      const table = db().tables.find((t) => t.id === Number(body.table_id ?? existing?.table_id) && t.restaurant_id === rid)
      if (!table) fail({ table_id: 'Choose a table in this restaurant.' })
      const start = body.start_time ?? existing?.start_time
      const end = body.end_time ?? existing?.end_time
      if (end <= start) fail({ end_time: 'End time must be later than start time.' })
      if (Number(body.party_size ?? existing?.party_size) > table.capacity) fail({ party_size: `Table ${table.table_number} seats ${table.capacity}.` })
      if (table.status === 'inactive') fail({ table_id: 'Reservations cannot use an inactive table.' })
      const date = body.reservation_date ?? existing?.reservation_date
      if (new Date(`${date}T${String(start).slice(0, 5)}`) <= new Date()) fail({ start_time: 'Reservations must be for a future time.' })
      // Mirrors the API's HTTP 409: pending/confirmed bookings on one table may not overlap.
      const clash = db().reservations.find(
        (r) =>
          r.id !== existing?.id &&
          r.table_id === table.id &&
          r.reservation_date === date &&
          ['pending', 'confirmed'].includes(r.status) &&
          r.start_time.slice(0, 5) < String(end).slice(0, 5) &&
          String(start).slice(0, 5) < r.end_time.slice(0, 5),
      )
      if (clash) fail({ detail: `Table ${table.table_number} is already booked from ${clash.start_time.slice(0, 5)} to ${clash.end_time.slice(0, 5)}. Choose another time or table.` })
      return table
    }

    const run = (fn) => (...args) => {
      const result = fn(...args)
      commit()
      return result
    }

    const demo = {
      // identity — /auth/*
      login: (email, password, experience) => {
        const user = db().users.find((u) => u.email === String(email).trim().toLowerCase())
        if (!user || user.password !== password) fail({ detail: 'The email or password is incorrect.' })
        if (!user.is_active) fail({ detail: 'This account has been deactivated. Contact support.' })
        if (user.kind !== experience) {
          const where = { business: 'business sign-in', customer: 'customer sign-in', admin: 'administrator console' }[user.kind]
          fail({ detail: `This account belongs to the ${where}.` })
        }
        user.last_login = now()
        const next = { userId: user.id, experience }
        write(SESSION_KEY, next)
        setSession(next)
        commit()
        return user
      },
      logout: () => {
        write(SESSION_KEY, null)
        setSession(null)
      },
      register: run(({ email, password, first_name, last_name, kind }) => {
        const normalized = String(email).trim().toLowerCase()
        if (db().users.some((u) => u.email === normalized)) fail({ email: 'An account with this email already exists.' })
        const user = { id: nextId(), email: normalized, password, first_name, last_name, kind, is_active: true, last_login: now(), date_joined: now(), updated_at: now() }
        db().users.push(user)
        const next = { userId: user.id, experience: kind }
        write(SESSION_KEY, next)
        setSession(next)
        return user
      }),
      updateProfile: run((fields) => Object.assign(me(), fields, { updated_at: now() })),
      changePassword: run(({ current_password, new_password }) => {
        if (me().password !== current_password) fail({ current_password: 'Current password is incorrect.' })
        me().password = new_password
        audit(null, 'password_changed', 'user', me().id)
      }),

      // restaurants — /restaurants/*
      createRestaurant: run((fields) => {
        const user = me()
        const r = {
          id: nextId(),
          name: fields.name,
          description: fields.description ?? '',
          address: fields.address ?? '',
          phone: fields.phone ?? '',
          is_active: true,
          owner_id: user.id,
          review_state: 'pending_review',
          listing: {
            cuisine: fields.cuisine ?? 'International',
            price_level: 2,
            rating: 0,
            review_count: 0,
            neighborhood: fields.city ?? '',
            image: '',
            accepts_reservations: fields.accepts_reservations ?? true,
            opening_hours: fields.opening_hours ?? '',
            tags: fields.tags ?? [],
          },
          settings: fields.settings ?? {},
          created_at: now(),
          updated_at: now(),
        }
        db().restaurants.push(r)
        db().memberships.push({ id: nextId(), restaurant_id: r.id, user_id: user.id, email: user.email, role: 'owner', created_at: now(), updated_at: now() })
        for (let n = 1; n <= (fields.table_count ?? 0); n++) {
          db().tables.push({ id: nextId(), restaurant_id: r.id, table_number: n, capacity: 4, status: 'available', created_at: now(), updated_at: now() })
        }
        return r
      }),
      updateRestaurant: run((rid, fields) => guard(rid, 'editRestaurant') || Object.assign(find('restaurants', rid), fields, { updated_at: now() })),

      // members — /restaurants/:rid/members/
      addMember: run((rid, { email, role }) => {
        guard(rid, 'manageMembers')
        const user = db().users.find((u) => u.email === String(email).trim().toLowerCase())
        if (!user) fail({ email: 'No RMS account uses this email yet. Ask them to create one under Create an account → Join my restaurant’s team, then add them again.' })
        if (user.kind !== 'business') fail({ email: 'Only business accounts can join a restaurant team.' })
        if (db().memberships.some((m) => m.restaurant_id === rid && m.user_id === user.id)) fail({ email: 'This person is already on the team.' })
        const m = { id: nextId(), restaurant_id: rid, user_id: user.id, email: user.email, role, created_at: now(), updated_at: now() }
        db().memberships.push(m)
        audit(rid, 'membership_created', 'restaurant_membership', m.id, { role, email: m.email })
        return m
      }),
      changeMemberRole: run((mid, role) => {
        const m = find('memberships', mid)
        guard(m.restaurant_id, 'manageMembers')
        if (m.role === 'owner') fail({ role: 'The owner role cannot be changed.' })
        audit(m.restaurant_id, 'membership_role_changed', 'restaurant_membership', m.id, { from: m.role, to: role })
        Object.assign(m, { role, updated_at: now() })
      }),
      removeMember: run((mid) => {
        const m = find('memberships', mid)
        guard(m.restaurant_id, 'manageMembers')
        if (m.role === 'owner') fail({ detail: 'The owner cannot be removed.' })
        db().memberships = db().memberships.filter((x) => x.id !== m.id)
        audit(m.restaurant_id, 'membership_removed', 'restaurant_membership', m.id, { email: m.email })
      }),

      // tables — /restaurants/:rid/tables/
      createTable: run((rid, { table_number, capacity, status = 'available' }) => {
        guard(rid, 'manageTables')
        if (db().tables.some((t) => t.restaurant_id === rid && t.table_number === Number(table_number))) fail({ table_number: 'This table number is already in use.' })
        const t = { id: nextId(), restaurant_id: rid, table_number: Number(table_number), capacity: Number(capacity), status, created_at: now(), updated_at: now() }
        db().tables.push(t)
        return t
      }),
      updateTable: run((tid, fields) => {
        const t = find('tables', tid)
        guard(t.restaurant_id, 'manageTables')
        if (fields.table_number && db().tables.some((x) => x.id !== t.id && x.restaurant_id === t.restaurant_id && x.table_number === Number(fields.table_number))) {
          fail({ table_number: 'This table number is already in use.' })
        }
        Object.assign(t, fields, { updated_at: now() })
      }),
      deleteTable: run((tid) => {
        guard(find('tables', tid).restaurant_id, 'manageTables')
        db().tables = db().tables.filter((t) => t.id !== tid)
      }),

      // menu — /menu/categories/, /menu/items/
      saveCategory: run((rid, fields, id) => {
        guard(rid, 'manageMenu')
        if (db().categories.some((c) => c.restaurant === rid && c.name.toLowerCase() === fields.name.toLowerCase() && c.id !== id)) fail({ name: 'A category with this name already exists.' })
        if (id) return Object.assign(find('categories', id), fields, { updated_at: now() })
        const position = Math.max(-1, ...db().categories.filter((c) => c.restaurant === rid).map((c) => c.position)) + 1
        const c = { id: nextId(), restaurant: rid, position, is_active: true, description: '', ...fields, created_at: now(), updated_at: now() }
        db().categories.push(c)
        return c
      }),
      deleteCategory: run((id) => {
        guard(find('categories', id).restaurant, 'manageMenu')
        db().categories = db().categories.filter((c) => c.id !== id)
        db().items = db().items.filter((i) => i.category !== id)
      }),
      saveItem: run((fields, id) => {
        const category = Number(fields.category)
        guard(categoryRestaurant(db(), category), 'manageMenu')
        if (db().items.some((i) => i.category === category && i.name.toLowerCase() === fields.name.toLowerCase() && i.id !== id)) fail({ name: 'A dish with this name already exists in this category.' })
        const clean = { ...fields, category, price: toNumber(fields.price).toFixed(2) }
        if (id) return Object.assign(find('items', id), clean, { updated_at: now() })
        const item = { id: nextId(), is_available: true, description: '', ...clean, created_at: now(), updated_at: now() }
        db().items.push(item)
        return item
      }),
      deleteItem: run((id) => {
        guard(categoryRestaurant(db(), find('items', id).category), 'manageMenu')
        db().items = db().items.filter((i) => i.id !== id)
      }),

      // reservations — /restaurants/:rid/reservations/
      createReservation: run((rid, body) => {
        guard(rid, 'createReservations')
        const table = validateReservation(rid, body)
        const res = {
          id: nextId(),
          restaurant_id: rid,
          table_id: table.id,
          table_number: table.table_number,
          customer_id: body.customer_id ?? null,
          guest_name: body.guest_name ?? '',
          guest_phone: body.guest_phone ?? '',
          reservation_date: body.reservation_date,
          start_time: `${body.start_time.slice(0, 5)}:00`,
          end_time: `${body.end_time.slice(0, 5)}:00`,
          party_size: Number(body.party_size),
          status: 'pending',
          notes: body.notes ?? '',
          created_at: now(),
          updated_at: now(),
        }
        db().reservations.push(res)
        audit(rid, 'reservation_created', 'reservation', res.id)
        return res
      }),
      updateReservation: run((id, body) => {
        const res = find('reservations', id)
        guard(res.restaurant_id, 'manageReservations')
        if (['table_id', 'start_time', 'end_time', 'party_size', 'reservation_date'].some((k) => k in body)) {
          const table = validateReservation(res.restaurant_id, body, res)
          res.table_id = table.id
          res.table_number = table.table_number
        }
        Object.assign(res, { ...body, table_id: res.table_id }, { updated_at: now() })
        audit(res.restaurant_id, body.status === 'cancelled' ? 'reservation_cancelled' : 'reservation_updated', 'reservation', res.id, { status: res.status })
        return res
      }),

      // orders — /restaurants/:rid/orders/
      createOrder: run((rid, body) => {
        guard(rid, 'createOrders')
        const order = buildOrder(rid, body, null)
        audit(rid, 'order_created', 'order', order.id, { total: order.total })
        return order
      }),
      transitionOrder: run((oid, target) => {
        const order = find('orders', oid)
        guard(order.restaurant_id, target === 'cancelled' ? 'manageOrders' : 'operateOrders')
        if (!ORDER_TRANSITIONS[order.status].includes(target)) fail({ status: `An order cannot move from ${order.status} to ${target}.` })
        audit(order.restaurant_id, target === 'cancelled' ? 'order_cancelled' : 'order_status_changed', 'order', order.id, { from: order.status, to: target })
        order.status = target
        order.updated_at = now()
        return order
      }),

      // payments — /restaurants/:rid/orders/:oid/payments/
      recordPayment: run((oid, { amount, payment_method, reference = '' }) => {
        const order = find('orders', oid)
        guard(order.restaurant_id, 'recordPayments')
        if (order.status === 'cancelled') fail({ amount: 'Payments cannot be recorded for cancelled orders.' })
        const value = toNumber(amount)
        const { outstanding_total } = paymentSummary(db(), order)
        if (value <= 0) fail({ amount: 'Enter an amount greater than zero.' })
        if (value > outstanding_total + 0.001) fail({ amount: `This exceeds the outstanding balance of ${outstanding_total.toFixed(2)}.` })
        const p = { id: nextId(), order_id: order.id, restaurant_id: order.restaurant_id, amount: value.toFixed(2), payment_method, status: 'completed', reference, recorded_by_id: me()?.id, created_at: now() }
        db().payments.push(p)
        audit(order.restaurant_id, 'payment_recorded', 'payment', p.id, { amount: p.amount, payment_method, order_id: order.id })
        return p
      }),

      // inventory — /restaurants/:rid/inventory/items/
      saveInventoryItem: run((rid, fields, id) => {
        guard(rid, 'manageInventory')
        if (db().inventory.some((i) => i.restaurant_id === rid && i.name.toLowerCase() === fields.name.toLowerCase() && i.id !== id)) fail({ name: 'An inventory item with this name already exists.' })
        if (id) {
          const item = find('inventory', id)
          if (fields.unit && fields.unit !== item.unit && db().movements.some((m) => m.item_id === id)) fail({ unit: 'The unit cannot change after stock movements exist.' })
          audit(rid, fields.is_active === false ? 'inventory_item_archived' : 'inventory_item_updated', 'inventory_item', id)
          return Object.assign(item, fields, { updated_at: now() })
        }
        const item = { id: nextId(), restaurant_id: rid, is_active: true, ...fields, created_at: now(), updated_at: now() }
        db().inventory.push(item)
        audit(rid, 'inventory_item_created', 'inventory_item', item.id, { name: item.name })
        return item
      }),
      recordMovement: run((itemId, { movement_type, quantity_delta, reference = '', notes = '' }) => {
        const item = find('inventory', itemId)
        guard(item.restaurant_id, 'manageInventory')
        const delta = toNumber(quantity_delta)
        if (delta === 0) fail({ quantity_delta: 'Enter a quantity other than zero.' })
        if (balanceOf(db(), item.id) + delta < 0) fail({ quantity_delta: 'This would make the stock balance negative.' })
        const m = { id: nextId(), item_id: item.id, item_name: item.name, restaurant_id: item.restaurant_id, movement_type, quantity_delta: delta.toFixed(3), unit: item.unit, reference, notes, recorded_by_id: me()?.id, created_at: now() }
        db().movements.push(m)
        audit(item.restaurant_id, 'inventory_movement_recorded', 'inventory_movement', m.id, { item: item.name, delta: m.quantity_delta })
        return m
      }),

      // customer — proposed /me/* endpoints
      placeOrder: run((rid, body) => buildOrder(rid, body, me().id)),
      bookTable: run((rid, { reservation_date, start_time, party_size, notes }) => {
        const slot = availability(db(), rid, reservation_date, party_size).find((s) => s.time === start_time)
        if (!slot?.available) fail({ start_time: 'That time was just taken. Please choose another.' })
        const [h, m] = start_time.split(':').map(Number)
        const table = db().tables.find((t) => t.id === slot.table_id)
        const res = {
          id: nextId(),
          restaurant_id: rid,
          table_id: table.id,
          table_number: table.table_number,
          customer_id: me().id,
          reservation_date,
          start_time: `${start_time}:00`,
          end_time: `${String(Math.min(23, h + 2)).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`,
          party_size,
          status: 'pending',
          notes: notes ?? '',
          created_at: now(),
          updated_at: now(),
        }
        db().reservations.push(res)
        return res
      }),
      cancelMyReservation: run((id) => {
        const res = find('reservations', id)
        if (!['pending', 'confirmed'].includes(res.status)) fail({ detail: 'This reservation can no longer be cancelled.' })
        res.status = 'cancelled'
        res.updated_at = now()
      }),
      toggleFavorite: run((rid) => {
        const user = me()
        const favorites = new Set(user.favorites ?? [])
        if (favorites.has(rid)) favorites.delete(rid)
        else favorites.add(rid)
        user.favorites = [...favorites]
      }),

      // platform administration — proposed /admin/* endpoints
      setRestaurantReview: run((rid, review_state) => Object.assign(find('restaurants', rid), { review_state, updated_at: now() })),
      setRestaurantActive: run((rid, is_active) => Object.assign(find('restaurants', rid), { is_active, updated_at: now() })),
      setUserActive: run((uid, is_active) => {
        if (uid === me()?.id) fail({ detail: 'You cannot change your own account status.' })
        Object.assign(find('users', uid), { is_active })
      }),
      resolveSecurityEvent: run((id, resolved) => Object.assign(find('security', id), { resolved })),

      resetDemo: () => {
        write(DB_KEY, null)
        database = createSeed()
        commit()
      },
    }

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
    const isApi = session?.mode === 'api'
    const customerProfile = viaApi(createCustomerActions(() => customerDb, () => apiUserRef.current, refresh).updateProfile)

    return {
      ...demo,
      ...remoteWrapped,
      // Restaurant teams and customers sign in against the API; the admin preview stays on demo accounts.
      login: (email, password, experience, remember) =>
        experience === 'admin'
          ? demo.login(email, password, experience)
          : remoteWrapped.login(email, password, experience, remember).then(async (user) => {
              if (experience === 'business') await remoteActions.loadWorkspaces()
              return user
            }),
      register: (fields) => remoteWrapped.register(fields),
      updateProfile: !isApi ? demo.updateProfile : session.experience === 'customer' ? customerProfile : remoteWrapped.updateProfile,
      changePassword: isApi ? remoteWrapped.changePassword : demo.changePassword,
      logout: () => {
        if (!isApi) return demo.logout()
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
  }, [commit, session, refresh, remoteActions, setApiSession])

  const value = useMemo(
    () => {
      const live = session?.mode === 'api'
      const db = live ? remote : getDb()
      const user = live ? apiUser : session ? db.users.find((u) => u.id === session.userId) ?? null : null
      return { db, version, session, user, actions, live, booting, sessionNotice, refresh }
    },
    // `version` changes on every commit so consumers re-read the mutable db.
    [version, session, actions, apiUser, booting, sessionNotice, refresh],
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
  useEffect(() => {
    if (customer) customerActions.loadMine().catch(() => {})
  }, [customer, customerActions])

  const value = useMemo(() => {
    const prefs = customer ? readPrefs(customer.id) : {}
    const user = customer ? { ...customer, kind: 'customer', favorites: prefs.favorites ?? [], preferences: prefs.preferences } : null
    customerDb.users = user ? [user] : []
    return { ...parent, db: customerDb, user, actions: { ...parent.actions, ...customerActions } }
  }, [parent, customer, customerActions, version]) // eslint-disable-line react-hooks/exhaustive-deps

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
        toast?.error('Something went wrong. Please try again.')
        return undefined
      })
    }
    return done(result)
  } catch (err) {
    return fail(err)
  }
}
