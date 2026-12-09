/*
 * Pure read functions over the demo database. Each mirrors a backend
 * endpoint (noted in comments) so screens can later swap to API data
 * with the same shapes.
 */
import { addDays, fullName, parseDate, toISODate, toNumber } from '../utils/format'

export const ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed', 'cancelled']
export const ACTIVE_ORDER_STATUSES = ['pending', 'confirmed', 'preparing', 'ready', 'served']

/** Mirrors backend/domain/orders/state_machine.py */
export const ORDER_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: ['completed'],
  completed: [],
  cancelled: [],
}

export const NEXT_STEP = {
  pending: { next: 'confirmed', label: 'Confirm order' },
  confirmed: { next: 'preparing', label: 'Start preparing' },
  preparing: { next: 'ready', label: 'Mark ready' },
  ready: { next: 'served', label: 'Mark served' },
  served: { next: 'completed', label: 'Complete order' },
}

export const PAYMENT_METHODS = [
  { value: 'card', label: 'Card' },
  { value: 'cash', label: 'Cash' },
  { value: 'mobile_money', label: 'Mobile money' },
  { value: 'bank_transfer', label: 'Bank transfer' },
]

export const INVENTORY_UNITS = [
  { value: 'each', label: 'Each' },
  { value: 'g', label: 'Gram (g)' },
  { value: 'kg', label: 'Kilogram (kg)' },
  { value: 'ml', label: 'Millilitre (ml)' },
  { value: 'l', label: 'Litre (l)' },
]

export const MOVEMENT_TYPES = [
  { value: 'receipt', label: 'Receipt', hint: 'Stock delivered from a supplier', sign: 1 },
  { value: 'issue', label: 'Issue', hint: 'Stock used in the kitchen or bar', sign: -1 },
  { value: 'waste', label: 'Waste', hint: 'Spoiled, damaged or discarded stock', sign: -1 },
  { value: 'adjustment', label: 'Adjustment', hint: 'Correction after a stock count', sign: 0 },
]

// -- lookups ---------------------------------------------------------------

export const userById = (db, id) => db.users.find((u) => u.id === id)
export const restaurantById = (db, id) => db.restaurants.find((r) => r.id === id)
export const tableById = (db, id) => db.tables.find((t) => t.id === id)
export const categoryRestaurant = (db, categoryId) => db.categories.find((c) => c.id === categoryId)?.restaurant

/*
 * Guest details on reservations. The API has no guest name or phone: it
 * records the signed-in user who made the booking (for phone and walk-in
 * bookings, the staff member). Until it does, the team's bookings keep the
 * guest on the first line of the notes, which the API stores:
 *   "Guest: Ana Silva · +250 788 000 000"
 */
const GUEST_LINE = /^Guest: (.+?)(?: · (.+))?$/

/** Notes with the guest line first. */
export function notesWithGuest(notes, name, phone) {
  const line = `Guest: ${String(name).trim()}${phone?.trim() ? ` · ${phone.trim()}` : ''}`
  return notes?.trim() ? `${line}\n${notes.trim()}` : line
}

/** `{ guest_name, guest_phone, notes }` of a reservation, reading the guest line when there is one. */
export function reservationGuest(r) {
  if (r.guest_name) return { guest_name: r.guest_name, guest_phone: r.guest_phone ?? '', notes: r.notes ?? '' }
  const [first, ...rest] = String(r.notes ?? '').split('\n')
  const match = GUEST_LINE.exec(first)
  if (!match) return { guest_name: '', guest_phone: '', notes: r.notes ?? '' }
  return { guest_name: match[1], guest_phone: match[2] ?? '', notes: rest.join('\n') }
}

/** Who a reservation is for: the guest, else the booking user, else the booking number. */
export function reservationName(db, r) {
  const { guest_name } = reservationGuest(r)
  if (guest_name) return guest_name
  const user = userById(db, r.customer_id)
  return user ? fullName(user) : `Booking #${r.id}`
}

export function membershipsForUser(db, userId) {
  return db.memberships.filter((m) => m.user_id === userId)
}

/** GET /restaurants/ — restaurants the user belongs to */
export function restaurantsForUser(db, userId) {
  const ids = new Set(membershipsForUser(db, userId).map((m) => m.restaurant_id))
  return db.restaurants.filter((r) => ids.has(r.id))
}

export function roleIn(db, userId, restaurantId) {
  return db.memberships.find((m) => m.user_id === userId && m.restaurant_id === restaurantId)?.role ?? null
}

export const menuCategories = (db, rid) => db.categories.filter((c) => c.restaurant === rid).sort((a, b) => a.position - b.position)
export const menuItems = (db, rid) => db.items.filter((i) => categoryRestaurant(db, i.category) === rid)

// -- orders & payments -------------------------------------------------------

export const ordersFor = (db, rid) => db.orders.filter((o) => o.restaurant_id === rid).sort((a, b) => b.created_at.localeCompare(a.created_at))

export const paymentsFor = (db, orderId) => db.payments.filter((p) => p.order_id === orderId)

export function paidTotal(db, orderId) {
  return paymentsFor(db, orderId).reduce((s, p) => s + toNumber(p.amount), 0)
}

/** GET /restaurants/:rid/orders/:oid/payment-summary/ */
export function paymentSummary(db, order) {
  const paid = paidTotal(db, order.id)
  const outstanding = order.status === 'cancelled' ? 0 : Math.max(0, toNumber(order.total) - paid)
  return {
    order_total: toNumber(order.total),
    paid_total: paid,
    outstanding_total: outstanding,
    payment_status: paid === 0 ? 'unpaid' : outstanding < 0.005 ? 'paid' : 'partially_paid',
  }
}

export function ordersInRange(db, rid, start, end) {
  const from = parseDate(start)
  const to = addDays(parseDate(end), 1)
  return db.orders.filter((o) => {
    const d = new Date(o.created_at)
    return (rid === null || o.restaurant_id === rid) && d >= from && d < to
  })
}

/** GET /restaurants/:rid/analytics/performance-summary/ */
export function performance(db, orders) {
  const live = orders.filter((o) => o.status !== 'cancelled')
  const gross = live.reduce((s, o) => s + toNumber(o.total), 0)
  const states = live.map((o) => paymentSummary(db, o))
  const collected = states.reduce((s, p) => s + p.paid_total, 0)
  return {
    total_orders: live.length,
    cancelled_orders: orders.length - live.length,
    gross_sales: gross,
    amount_collected: collected,
    outstanding_amount: gross - collected,
    average_order_value: live.length ? gross / live.length : 0,
    paid_order_count: states.filter((s) => s.payment_status === 'paid').length,
    partially_paid_order_count: states.filter((s) => s.payment_status === 'partially_paid').length,
    unpaid_order_count: states.filter((s) => s.payment_status === 'unpaid').length,
  }
}

function bucketKey(date, grouping) {
  if (grouping === 'month') return toISODate(new Date(date.getFullYear(), date.getMonth(), 1))
  if (grouping === 'week') return toISODate(addDays(date, -((date.getDay() + 6) % 7)))
  return toISODate(date)
}

/** GET /restaurants/:rid/analytics/sales-trends/?grouping=day|week|month */
export function salesTrend(db, orders, start, end, grouping = 'day') {
  const buckets = new Map()
  for (let d = parseDate(start); d <= parseDate(end); d = addDays(d, 1)) {
    buckets.set(bucketKey(d, grouping), { order_count: 0, gross_sales: 0, paid_amount: 0 })
  }
  for (const o of orders) {
    if (o.status === 'cancelled') continue
    const b = buckets.get(bucketKey(new Date(o.created_at), grouping))
    if (!b) continue
    b.order_count += 1
    b.gross_sales += toNumber(o.total)
    b.paid_amount += paidTotal(db, o.id)
  }
  return [...buckets.entries()].map(([period, b]) => ({ period, ...b, outstanding_amount: b.gross_sales - b.paid_amount }))
}

/** GET /restaurants/:rid/analytics/top-selling-items/ and revenue-by-menu-item/ */
export function itemSales(orders) {
  const map = new Map()
  for (const o of orders) {
    if (o.status === 'cancelled') continue
    for (const i of o.items) {
      const row = map.get(i.item_name) ?? { menu_item_id: i.menu_item_id, item_name: i.item_name, quantity_sold: 0, gross_sales: 0, orders: new Set() }
      row.quantity_sold += i.quantity
      row.gross_sales += toNumber(i.line_total)
      row.orders.add(o.id)
      map.set(i.item_name, row)
    }
  }
  return [...map.values()]
    .map(({ orders: set, ...r }) => ({ ...r, order_count: set.size }))
    .sort((a, b) => b.quantity_sold - a.quantity_sold)
}

/** GET /restaurants/:rid/reports/payment-methods/ */
export function methodBreakdown(db, orders) {
  const ids = new Set(orders.map((o) => o.id))
  return PAYMENT_METHODS.map(({ value, label }) => {
    const rows = db.payments.filter((p) => ids.has(p.order_id) && p.payment_method === value)
    return { payment_method: value, label, total_amount_paid: rows.reduce((s, p) => s + toNumber(p.amount), 0), transaction_count: rows.length }
  })
}

/** GET /restaurants/:rid/reports/order-statuses/ */
export function statusBreakdown(orders) {
  return ORDER_STATUSES.map((status) => {
    const rows = orders.filter((o) => o.status === status)
    return { status, order_count: rows.length, total_order_value: rows.reduce((s, o) => s + toNumber(o.total), 0) }
  })
}

/** Percentage change between two numbers, guarded against division by zero. */
export const change = (current, previous) => (previous ? ((current - previous) / previous) * 100 : 0)

// -- inventory -------------------------------------------------------------

export const movementsFor = (db, itemId) => db.movements.filter((m) => m.item_id === itemId).sort((a, b) => b.created_at.localeCompare(a.created_at))

export const balanceOf = (db, itemId) => db.movements.filter((m) => m.item_id === itemId).reduce((s, m) => s + toNumber(m.quantity_delta), 0)

/**
 * The backend has no reorder threshold yet. An item is "low" below 25% of its
 * largest delivery, and "out" at zero. Replace when thresholds are modelled.
 */
export function stockLevel(db, item) {
  return levelFrom(item.is_active, balanceOf(db, item.id), db.movements.filter((m) => m.item_id === item.id))
}

/**
 * The same rule from a balance and the item's movements. Without movements
 * (`null`: an API list has balances only) "low" cannot be worked out, so the
 * level is just out or in stock, and `ratio` is null.
 */
export function levelFrom(isActive, balance, movements) {
  if (!isActive) return { status: 'archived', ratio: 0, balance }
  if (!movements) return { balance, ratio: null, status: balance <= 0 ? 'out' : 'in_stock' }
  const largestReceipt = Math.max(0, ...movements.filter((m) => m.movement_type === 'receipt').map((m) => toNumber(m.quantity_delta)))
  const ratio = largestReceipt ? balance / largestReceipt : 1
  return { balance, ratio, status: balance <= 0 ? 'out' : ratio < 0.25 ? 'low' : 'in_stock' }
}

export const inventoryFor = (db, rid) => db.inventory.filter((i) => i.restaurant_id === rid).map((i) => ({ ...i, ...stockLevel(db, i) }))

// -- customer ------------------------------------------------------------------

/** Proposed: GET /public/restaurants/ */
export function publicRestaurants(db) {
  return db.restaurants
    .filter((r) => r.is_active && r.review_state === 'approved')
    .map((r) => ({ ...r, ...r.listing, listing: undefined }))
}

/** Proposed: GET /public/restaurants/:rid/availability/?date&party_size */
export function availability(db, rid, date, partySize) {
  const slots = ['12:00', '12:30', '13:00', '13:30', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30']
  const fits = db.tables.filter((t) => t.restaurant_id === rid && t.status !== 'inactive' && t.capacity >= partySize)
  const isToday = date === toISODate(new Date())
  const nowTime = new Date().toTimeString().slice(0, 5)
  return slots.map((time) => {
    const taken = new Set(
      db.reservations
        .filter((x) => x.restaurant_id === rid && x.reservation_date === date && x.status !== 'cancelled' && x.start_time.slice(0, 5) <= time && x.end_time.slice(0, 5) > time)
        .map((x) => x.table_id),
    )
    const free = fits.filter((t) => !taken.has(t.id)).sort((a, b) => a.capacity - b.capacity)
    return { time, available: free.length > 0 && !(isToday && time <= nowTime), table_id: free[0]?.id ?? null }
  })
}
