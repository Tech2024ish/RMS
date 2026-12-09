/*
 * API responses → the frontend model the demo store already uses, so screens
 * read one shape in both modes. Rules:
 * - Money and quantities on records stay as the API's decimal strings
 *   ("12.50"), exactly as the demo store keeps them. Computed figures
 *   (summaries, reports, balances) become numbers, as the demo selectors return.
 * - Nothing the API does not send is invented. Frontend-only containers that
 *   pages read without guards (`listing`, `settings`) are empty objects.
 */
import { toNumber } from '../utils/format'

/** Decimal string → number; null and undefined stay null. */
export const decimal = (value) => (value === null || value === undefined || value === '' ? null : toNumber(value))

/** Converts the named keys of `row` from decimal strings to numbers. */
function numbers(row, keys) {
  const out = { ...row }
  for (const key of keys) if (key in out) out[key] = toNumber(out[key])
  return out
}

// -- identity ------------------------------------------------------------------

/** GET /auth/me/: id, email, first_name, last_name, date_joined, updated_at. */
export const toUser = (u) => ({ ...u, first_name: u.first_name ?? '', last_name: u.last_name ?? '' })

// -- restaurants -----------------------------------------------------------------

/**
 * `owner_id` is not in the API response; the restaurants list only returns
 * restaurants the caller owns, so the service passes the owner in.
 */
export const toRestaurant = (r, ownerId = null) => ({ ...r, owner_id: ownerId, listing: {}, settings: {} })

export const toMembership = (m, restaurantId) => ({ ...m, restaurant_id: restaurantId })

/**
 * The owner is `Restaurant.owner`, never a membership row, so the members
 * list leaves them out. This row stands in for them on the Team page.
 */
export const ownerMembership = (restaurant, user) => ({
  id: `owner-${restaurant.id}`,
  restaurant_id: restaurant.id,
  user_id: user.id,
  email: user.email,
  role: 'owner',
  created_at: restaurant.created_at,
  updated_at: restaurant.updated_at,
})

export const toTable = (t) => t

// -- menu ------------------------------------------------------------------------

export const toCategory = (c) => c
export const toMenuItem = (i) => i

/** GET /restaurants/:id/menu/ → categories and items in the management shape. */
export function fromPublicMenu(menu) {
  const categories = []
  const items = []
  for (const c of menu?.categories ?? []) {
    categories.push({ id: c.id, restaurant: menu.id, name: c.name, description: c.description, position: c.position, is_active: true })
    for (const i of c.items ?? []) items.push({ ...i, category: c.id, is_available: true })
  }
  return { restaurant: { id: menu?.id, name: menu?.name, description: menu?.description, address: menu?.address, phone: menu?.phone }, categories, items }
}

// -- reservations, orders, payments --------------------------------------------------

export const toReservation = (r) => ({ ...r, notes: r.notes ?? '' })
export const toOrder = (o) => ({ ...o, notes: o.notes ?? '', items: o.items ?? [] })
export const toOrderItem = (i) => i
export const toPayment = (p) => ({ ...p, reference: p.reference ?? '' })

export const toPaymentSummary = (s) => numbers(s, ['order_total', 'paid_total', 'outstanding_total'])

// -- inventory -------------------------------------------------------------------

export const toInventoryItem = (i) => ({ ...i, balance: toNumber(i.balance) })
export const toMovement = (m) => ({ ...m, reference: m.reference ?? '', notes: m.notes ?? '' })

// -- reports and analytics ---------------------------------------------------------

const MONEY_KEYS = [
  'total_order_value',
  'total_amount_paid',
  'total_outstanding',
  'gross_sales',
  'paid_amount',
  'outstanding_amount',
  'amount_collected',
  'average_order_value',
  'total_amount_collected',
  'average_payment_amount',
  'order_total',
  'paid_total',
  'outstanding_total',
]

export const toReportRow = (row) => numbers(row, MONEY_KEYS)

export const toPaymentCollection = (r) => ({ ...toReportRow(r), by_method: (r.by_method ?? []).map(toReportRow) })

// -- audit -----------------------------------------------------------------------

export const toAuditEvent = (e, restaurantId) => ({ ...e, restaurant_id: restaurantId, metadata: e.metadata ?? {} })
