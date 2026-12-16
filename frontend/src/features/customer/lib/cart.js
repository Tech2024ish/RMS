/*
 * Cart and checkout rules that do not depend on React.
 *
 * The cart in the browser keeps the price a dish had when it was added. The server prices
 * every order from the live menu, so before checkout the cart is compared with the menu:
 * dishes that were removed or sold out block the order, and changed prices are shown.
 */
import { openAt } from './hours.js'

/** POST /me/orders/ accepts at most 500 characters of notes. */
export const ORDER_NOTES_LIMIT = 500
/** Room left for the guest's own note once pickup and contact lines are added. */
export const CART_NOTE_LIMIT = 280
export const CONTACT_NAME_LIMIT = 80
export const PHONE_PATTERN = /^[+\d][\d\s()-]{6,19}$/

/**
 * lines: cart lines { id, name, price, quantity }; items: the restaurant's menu items, or
 * null while the menu is loading. Each line gets `state` ('ok' | 'unavailable' | 'removed'
 * | 'unknown') and `currentPrice`; totals use current prices for dishes that can be ordered.
 */
export function reconcileCart(lines, items) {
  const checked = lines.map((line) => {
    if (!items) return { ...line, state: 'unknown', currentPrice: line.price, priceChanged: false }
    const item = items.find((i) => i.id === line.id)
    if (!item) return { ...line, state: 'removed', currentPrice: line.price, priceChanged: false }
    const currentPrice = Number(item.price)
    return { ...line, name: item.name, state: item.is_available ? 'ok' : 'unavailable', currentPrice, priceChanged: currentPrice !== line.price }
  })
  const orderable = checked.filter((l) => l.state === 'ok' || l.state === 'unknown')
  return {
    lines: checked,
    subtotal: orderable.reduce((s, l) => s + l.currentPrice * l.quantity, 0),
    count: orderable.reduce((s, l) => s + l.quantity, 0),
    problems: checked.filter((l) => l.state === 'unavailable' || l.state === 'removed'),
    priceChanges: checked.filter((l) => l.priceChanged),
    checked: Boolean(items),
  }
}

/**
 * The order notes the restaurant's staff read. They stay in English whatever language the
 * guest browses in, and never exceed what the API accepts.
 */
export function orderNotes({ note = '', fulfilment, contactName, phone }) {
  const how = fulfilment.type === 'table' ? `Dine-in: booking RES-${fulfilment.reservationId}` : `Pickup: ${fulfilment.time || 'ASAP'}`
  const contact = `Contact: ${contactName.trim()}, ${phone.trim()}`
  const fixed = [how, contact].join(' · ')
  const room = ORDER_NOTES_LIMIT - fixed.length - 3
  const own = note.trim().slice(0, Math.max(0, room))
  return [own, fixed].filter(Boolean).join(' · ')
}

/**
 * '' when `time` ('HH:MM', today) works for a scheduled pickup, else the reason:
 * 'required', 'past' (less than `leadMinutes` from now) or 'closed' (outside published hours).
 */
export function pickupTimeError(time, { now = new Date(), hours = null, leadMinutes = 15 } = {}) {
  if (!time) return 'required'
  const [h, m] = time.split(':').map(Number)
  if (h * 60 + m < now.getHours() * 60 + now.getMinutes() + leadMinutes) return 'past'
  if (Array.isArray(hours) && !openAt(hours, time, now)) return 'closed'
  return ''
}

/**
 * The guest's active bookings from today on, soonest first: at one restaurant (those an order
 * can be attached to), or at any restaurant when `restaurantId` is null.
 */
export function upcomingBookings(reservations, restaurantId, todayISO) {
  return reservations
    .filter((r) => (restaurantId === null || r.restaurant_id === restaurantId) && ['pending', 'confirmed'].includes(r.status) && r.reservation_date >= todayISO)
    .sort((a, b) => `${a.reservation_date}${a.start_time}`.localeCompare(`${b.reservation_date}${b.start_time}`))
}

/** Items of a past order that can be ordered again from the current menu, at today's prices. */
export function reorderable(orderItems, menuItems) {
  const lines = []
  for (const i of orderItems) {
    const item = menuItems.find((x) => x.id === i.menu_item_id && x.is_available)
    if (item) lines.push({ item, quantity: i.quantity })
  }
  return { lines, missing: orderItems.length - lines.length }
}
