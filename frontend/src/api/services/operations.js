/*
 * Restaurant operations: reservations, orders, payments and inventory —
 * backend/domain/{reservations,orders,payments,inventory}/restaurant_urls.py.
 */
import { toInventoryItem, toMovement, toOrder, toOrderItem, toPayment, toPaymentSummary, toReservation } from '../adapters'
import { api } from '../client'
import { fetchAll, toPage } from '../pagination'

const base = (rid) => `/restaurants/${rid}`

const hhmm = (time) => String(time).slice(0, 5)

// -- reservations (view and create: all; change and cancel: owner and manager) -------

/** Filters: status, date (one YYYY-MM-DD day), table. There is no date range. */
export const listReservations = (rid, query, options) => fetchAll(`${base(rid)}/reservations/`, { ...options, query, adapt: toReservation })

function reservationBody(fields) {
  const body = {}
  if (fields.table_id !== undefined) body.table_id = Number(fields.table_id)
  if (fields.reservation_date !== undefined) body.reservation_date = fields.reservation_date
  if (fields.start_time !== undefined) body.start_time = hhmm(fields.start_time)
  if (fields.end_time !== undefined) body.end_time = hhmm(fields.end_time)
  if (fields.party_size !== undefined) body.party_size = Number(fields.party_size)
  if (fields.status !== undefined) body.status = fields.status
  if (fields.notes !== undefined) body.notes = fields.notes
  return body
}

/** New reservations start as pending; the signed-in user is recorded as the customer. 409 on overlap. */
export const createReservation = async (rid, fields) => {
  const body = reservationBody(fields)
  delete body.status
  return toReservation(await api.post(`${base(rid)}/reservations/`, body))
}
export const updateReservation = async (rid, id, fields) => toReservation(await api.patch(`${base(rid)}/reservations/${id}/`, reservationBody(fields)))

// -- orders --------------------------------------------------------------------------------

/** Filters: status, table, reservation, customer, date_from, date_to, created_after, created_before. */
export const listOrders = (rid, query, options) => fetchAll(`${base(rid)}/orders/`, { ...options, query, adapt: toOrder })
export const ordersPage = async (rid, query, options) => toPage(await api.get(`${base(rid)}/orders/`, { ...options, query }), toOrder)
export const getOrder = async (rid, id, options) => toOrder(await api.get(`${base(rid)}/orders/${id}/`, options))

export const createOrder = async (rid, { table_id = null, reservation_id = null, notes = '', items }) =>
  toOrder(
    await api.post(`${base(rid)}/orders/`, {
      table_id: table_id ? Number(table_id) : null,
      reservation_id: reservation_id ? Number(reservation_id) : null,
      notes,
      items: items.map(({ menu_item_id, quantity }) => ({ menu_item_id: Number(menu_item_id), quantity: Number(quantity) })),
    }),
  )

/** Target status → the API's transition action (orders/views.py ORDER_ACTIONS). */
export const TRANSITION_ACTIONS = { confirmed: 'confirm', preparing: 'prepare', ready: 'ready', served: 'serve', completed: 'complete' }

/**
 * Moves an order to `target`. Forward steps use POST …/{action}/ (any member);
 * cancelling uses PATCH status=cancelled (owner and manager; refused once a
 * payment exists).
 */
export async function transitionOrder(rid, id, target) {
  if (target === 'cancelled') return toOrder(await api.patch(`${base(rid)}/orders/${id}/`, { status: 'cancelled' }))
  const action = TRANSITION_ACTIONS[target]
  if (!action) throw new Error(`No order action moves an order to "${target}".`)
  return toOrder(await api.post(`${base(rid)}/orders/${id}/${action}/`))
}

/** Owner and manager only. */
export const updateOrderNotes = async (rid, id, notes) => toOrder(await api.patch(`${base(rid)}/orders/${id}/`, { notes }))

/** Item changes are allowed while pending or confirmed and before any payment. */
export const addOrderItem = async (rid, id, { menu_item_id, quantity }) =>
  toOrderItem(await api.post(`${base(rid)}/orders/${id}/items/`, { menu_item_id: Number(menu_item_id), quantity: Number(quantity) }))
export const updateOrderItem = async (rid, id, itemId, quantity) => toOrderItem(await api.patch(`${base(rid)}/orders/${id}/items/${itemId}/`, { quantity: Number(quantity) }))
export const removeOrderItem = (rid, id, itemId) => api.delete(`${base(rid)}/orders/${id}/items/${itemId}/`)

// -- payments (record: all members; list and summary: owner and manager) ---------------------------

export const listPayments = (rid, orderId, options) => fetchAll(`${base(rid)}/orders/${orderId}/payments/`, { ...options, adapt: toPayment })
export const paymentSummary = async (rid, orderId, options) => toPaymentSummary(await api.get(`${base(rid)}/orders/${orderId}/payment-summary/`, options))

/** One key per payment attempt: retrying with the same key never records twice (the API answers 200). */
export function newIdempotencyKey() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export const recordPayment = async (rid, orderId, { amount, payment_method, reference = '', idempotency_key }) =>
  toPayment(
    await api.post(`${base(rid)}/orders/${orderId}/payments/`, {
      amount: Number(amount).toFixed(2),
      payment_method,
      reference,
      idempotency_key,
    }),
  )

// -- inventory (view: all; changes: owner and manager) ----------------------------------------------

/** Filters: active (true/false), search. */
export const listInventory = (rid, query, options) => fetchAll(`${base(rid)}/inventory/items/`, { ...options, query, adapt: toInventoryItem })
export const getInventoryItem = async (rid, id, options) => toInventoryItem(await api.get(`${base(rid)}/inventory/items/${id}/`, options))

const inventoryBody = ({ name, unit, is_active }) => ({
  ...(name !== undefined && { name }),
  ...(unit !== undefined && { unit }),
  ...(is_active !== undefined && { is_active }),
})

export const createInventoryItem = async (rid, fields) => toInventoryItem(await api.post(`${base(rid)}/inventory/items/`, inventoryBody(fields)))
/** Archive with is_active=false; the unit cannot change once movements exist. */
export const updateInventoryItem = async (rid, id, fields) => toInventoryItem(await api.patch(`${base(rid)}/inventory/items/${id}/`, inventoryBody(fields)))

export const listMovements = (rid, itemId, query, options) =>
  fetchAll(`${base(rid)}/inventory/items/${itemId}/movements/`, { ...options, query, adapt: toMovement })

/** Signed delta: receipts positive, issue and waste negative, adjustments either. */
export const recordMovement = async (rid, itemId, { movement_type, quantity_delta, reference = '', notes = '' }) =>
  toMovement(
    await api.post(`${base(rid)}/inventory/items/${itemId}/movements/`, {
      movement_type,
      quantity_delta: Number(quantity_delta).toFixed(3),
      reference,
      notes,
    }),
  )
