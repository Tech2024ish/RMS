/*
 * End-to-end integration tests: the real frontend data layer (src/data/api.js
 * and src/data/remote.js) against a running RMS backend and its database.
 *
 *   RMS_API_URL=http://localhost:8000/api/v1 node --test tests/
 *
 * Every run registers fresh accounts with unique emails and creates its own
 * restaurant, so it never changes existing data.
 *
 * New accounts normally must confirm their email with an emailed code before
 * signing in. These tests cannot read email, so run the backend with
 * EMAIL_VERIFICATION_REQUIRED=false (the code flow is covered by the backend's
 * domain/identity/tests/test_email_codes.py).
 */
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { after, before, describe, test } from 'node:test'

const API = process.env.RMS_API_URL ?? 'http://localhost:8000/api/v1'
globalThis.RMS_API_BASE_URL = API

// Browser storage shims (the client keeps the refresh token in Web Storage).
const memoryStorage = () => {
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }
}
globalThis.sessionStorage = memoryStorage()
globalThis.localStorage = memoryStorage()

const client = await import('../src/data/api.js')
const { createRemoteActions, createRemoteDb } = await import('../src/data/remote.js')
const { createCustomerActions, createCustomerDb } = await import('../src/data/customer.js')

const PASSWORD = 'Rms-Integration-2026!'
const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const email = (role) => `it-${role}-${stamp}@example.com`

/** One signed-in frontend session: its own cache, user and actions, like one browser tab. */
function session() {
  const state = { db: createRemoteDb(), user: null, commits: 0 }
  state.actions = createRemoteActions(
    () => state.db,
    () => state.user,
    () => state.commits++,
    (user) => {
      state.user = user
    },
  )
  return state
}

async function signIn(role) {
  client.clearTokens()
  const s = session()
  await s.actions.login(email(role), PASSWORD, 'business', false)
  await s.actions.loadWorkspaces()
  return s
}

/** RFC 6238 code for a base32 secret, as an authenticator app computes it. */
function totp(secret, offsetSteps = 0) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)))
  const step = Math.floor(Date.now() / 30000) + offsetSteps
  const msg = Buffer.alloc(8)
  msg.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', key).update(msg).digest()
  const o = h[h.length - 1] & 0xf
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0')
}

/** The next date (at least `days` ahead) that falls on `weekday` (0 = Monday). */
function nextWeekday(weekday, days = 3) {
  for (let d = days; ; d++) {
    const date = new Date(Date.now() + d * 86400000).toISOString().slice(0, 10)
    if ((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7 === weekday) return date
  }
}

const future = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)

describe('RMS frontend ↔ backend integration', { concurrency: false }, () => {
  let owner
  let rid
  let table
  let dish

  before(async () => {
    const res = await fetch(API.replace(/\/api\/v1$/, '/health/ready'))
    assert.equal(res.status, 200, `backend not ready at ${API}`)
  })

  // The test restaurant keeps its history (payments are immutable), so it cannot be
  // deleted. Deactivate it so it never appears in the public customer listing.
  after(async () => {
    if (!rid) return
    await signIn('owner')
    await client.api.patch(`/restaurants/${rid}/`, { is_active: false })
    client.clearTokens()
  })

  test('registration and JWT sign-in return the authenticated user', async () => {
    owner = session()
    const user = await owner.actions.register({ email: email('owner'), password: PASSWORD, first_name: 'Ida', last_name: 'Owner' })
    assert.equal(user.email, email('owner'))
    for (const role of ['manager', 'staff']) {
      await client.request('POST', '/auth/register/', { body: { email: email(role), password: PASSWORD, first_name: role }, auth: false })
    }
    const fresh = await signIn('owner')
    assert.equal(fresh.user.email, email('owner'))
    assert.deepEqual(fresh.db.restaurants, [], 'a new owner has no restaurants yet')
    owner = fresh
  })

  test('wrong password is rejected with the API message', async () => {
    const s = session()
    await assert.rejects(s.actions.login(email('owner'), 'wrong-password', 'business'), (err) => err.status === 401 && /credentials|account/i.test(err.message))
    await signIn('owner').then((s2) => (owner = s2))
  })

  test('owner creates a restaurant and sees it in the workspace with the owner role', async () => {
    const r = await owner.actions.createRestaurant({ name: `Integration Bistro ${stamp}`, description: 'IT', address: 'Kigali', phone: '+250 700 000 000', table_count: 2 })
    rid = r.id
    assert.equal(r.role, 'owner')
    await owner.actions.loadRestaurant(rid)
    assert.deepEqual(owner.db.status[rid].errors, {})
    assert.equal(owner.db.tables.filter((t) => t.restaurant_id === rid).length, 2)
  })

  test('access token refresh is single-flight and the session survives rotation', async () => {
    client.setTokens({ access: 'expired-or-invalid' })
    // Three concurrent requests all get 401; only one refresh may run (rotation blacklists the old token).
    const results = await Promise.all([client.api.get('/auth/me/'), client.api.get('/auth/me/'), client.api.get(`/restaurants/${rid}/tables/`)])
    assert.equal(results[0].email, email('owner'))
    assert.equal(results[2].length, 2)
    // A second refresh with the rotated token still works.
    await client.refreshAccessToken()
    assert.equal((await client.api.get('/auth/me/')).email, email('owner'))
  })

  test('menu categories and dishes persist', async () => {
    const category = await owner.actions.saveCategory(rid, { name: 'Mains' })
    dish = await owner.actions.saveItem({ category: category.id, name: 'Brochette', description: 'Goat skewers', price: '12.5' })
    assert.equal(dish.price, '12.50')
    await owner.actions.saveItem({ is_available: false }, dish.id)
    await owner.actions.saveItem({ is_available: true }, dish.id)
    const reread = session()
    reread.user = owner.user
    await reread.actions.loadWorkspaces()
    await reread.actions.loadRestaurant(rid)
    assert.ok(reread.db.items.some((i) => i.id === dish.id && i.name === 'Brochette' && i.is_available))
    await assert.rejects(owner.actions.saveCategory(rid, { name: '' }), (err) => err.status === 400 && 'name' in err.fields)
  })

  test('table changes persist and duplicate numbers show the field error', async () => {
    table = await owner.actions.createTable(rid, { table_number: 7, capacity: 6 })
    await owner.actions.updateTable(table.id, { status: 'occupied' })
    await owner.actions.updateTable(table.id, { status: 'available' })
    assert.equal(owner.db.tables.find((t) => t.id === table.id).status, 'available')
    await assert.rejects(owner.actions.createTable(rid, { table_number: 7, capacity: 2 }), (err) => err.status === 400 && 'table_number' in err.fields)
  })

  test('reservations are created, retrieved, and overlaps are refused', async () => {
    const body = { table_id: table.id, reservation_date: future(3), start_time: '19:00', end_time: '21:00', party_size: 4, guest_name: 'Aline', guest_phone: '0788', notes: 'Window' }
    const res = await owner.actions.createReservation(rid, body)
    assert.equal(res.status, 'pending')
    assert.equal(res.guest_name, 'Aline')
    assert.ok(owner.db.reservations.some((r) => r.id === res.id && r.notes === 'Window'))
    await assert.rejects(owner.actions.createReservation(rid, { ...body, start_time: '20:00', end_time: '22:00' }), (err) => err.status === 409)
    const confirmed = await owner.actions.updateReservation(res.id, { status: 'confirmed' })
    assert.equal(confirmed.status, 'confirmed')
  })

  let order
  test('orders are created and moved through every valid status; invalid moves are refused', async () => {
    order = await owner.actions.createOrder(rid, { table_id: table.id, notes: 'No onions', items: [{ menu_item_id: dish.id, quantity: 2 }] })
    assert.equal(order.status, 'pending')
    assert.equal(order.total, '25.00')
    await assert.rejects(owner.actions.transitionOrder(order.id, 'completed'), (err) => err.status === 400 || err.status === 409)
    for (const next of ['confirmed', 'preparing', 'ready', 'served']) {
      const moved = await owner.actions.transitionOrder(order.id, next)
      assert.equal(moved.status, next)
    }
  })

  test('payments: a repeated submission with one idempotency key is recorded once', async () => {
    const key = crypto.randomUUID()
    const [a, b] = await Promise.all([
      owner.actions.recordPayment(order.id, { amount: '10', payment_method: 'cash', idempotency_key: key }),
      owner.actions.recordPayment(order.id, { amount: '10', payment_method: 'cash', idempotency_key: key }),
    ])
    assert.equal(a.id, b.id)
    await owner.actions.recordPayment(order.id, { amount: '15', payment_method: 'card', idempotency_key: crypto.randomUUID() })
    assert.equal(owner.db.payments.filter((p) => p.order_id === order.id).length, 2)
    await assert.rejects(owner.actions.recordPayment(order.id, { amount: '1', payment_method: 'cash' }), (err) => err.status === 400)
    const summary = await client.api.get(`/restaurants/${rid}/orders/${order.id}/payment-summary/`)
    assert.equal(summary.payment_status, 'paid')
    const completed = await owner.actions.transitionOrder(order.id, 'completed')
    assert.equal(completed.status, 'completed')
  })

  test('inventory movements persist and cannot make stock negative', async () => {
    const item = await owner.actions.saveInventoryItem(rid, { name: 'Goat meat', unit: 'kg' })
    await owner.actions.recordMovement(item.id, { movement_type: 'receipt', quantity_delta: 10 })
    await owner.actions.recordMovement(item.id, { movement_type: 'issue', quantity_delta: -3 })
    const reread = await client.api.get(`/restaurants/${rid}/inventory/items/${item.id}/`)
    assert.equal(reread.balance, '7.000')
    assert.equal(owner.db.movements.filter((m) => m.item_id === item.id).length, 2)
    await assert.rejects(owner.actions.recordMovement(item.id, { movement_type: 'waste', quantity_delta: -50 }), (err) => err.status === 400)
  })

  test('owner adds team members by email; their workspace shows their role', async () => {
    await owner.actions.addMember(rid, { email: email('manager'), role: 'manager' })
    await owner.actions.addMember(rid, { email: email('staff'), role: 'staff' })
    await assert.rejects(owner.actions.addMember(rid, { email: `nobody-${stamp}@example.com`, role: 'staff' }), (err) => 'email' in err.fields)
    const staff = await signIn('staff')
    assert.deepEqual(staff.db.restaurants.map((r) => [r.id, r.role]), [[rid, 'staff']])
  })

  test('permission restrictions: staff can operate but not manage', async () => {
    const staff = await signIn('staff')
    await staff.actions.loadRestaurant(rid)
    assert.ok(staff.db.items.some((i) => i.id === dish.id), 'staff read the menu through the public menu')
    const o = await staff.actions.createOrder(rid, { items: [{ menu_item_id: dish.id, quantity: 1 }] })
    assert.equal((await staff.actions.transitionOrder(o.id, 'confirmed')).status, 'confirmed')
    await assert.rejects(staff.actions.transitionOrder(o.id, 'cancelled'), (err) => [403, 404].includes(err.status))
    await assert.rejects(staff.actions.createTable(rid, { table_number: 99, capacity: 2 }), (err) => [403, 404].includes(err.status))
    await assert.rejects(staff.actions.saveCategory(rid, { name: 'Hack' }), (err) => [400, 403, 404].includes(err.status))
    await assert.rejects(client.api.get(`/restaurants/${rid}/audit-events/`), (err) => err.status === 404)
    await assert.rejects(client.api.patch(`/restaurants/${rid}/`, { name: 'Hijacked' }), (err) => err.status === 404)

    const manager = await signIn('manager')
    await manager.actions.loadRestaurant(rid)
    assert.deepEqual(manager.db.status[rid].errors, {}, 'managers load tables, orders, members and audit')
    assert.equal((await manager.actions.transitionOrder(o.id, 'cancelled')).status, 'cancelled')
    await assert.rejects(manager.actions.addMember(rid, { email: email('owner'), role: 'staff' }), (err) => err.status === 404)
  })

  test('customer browses publicly, books and orders; the restaurant team sees and confirms both', async () => {
    client.clearTokens()
    // Anonymous browsing: public restaurant list, menu and availability.
    const guest = { db: createCustomerDb(), user: null }
    guest.actions = createCustomerActions(() => guest.db, () => guest.user, () => {})
    await guest.actions.loadRestaurants()
    assert.ok(guest.db.restaurants.some((r) => r.id === rid))
    await guest.actions.loadMenu(rid)
    assert.ok(guest.db.items.some((i) => i.id === dish.id))
    const day = future(5)
    const slots = await guest.actions.loadAvailability(rid, day, 2)
    assert.ok(slots.find((x) => x.time === '19:00').available)
    await assert.rejects(guest.actions.bookTable(rid, { reservation_date: day, start_time: '19:00', party_size: 2 }), (err) => err.status === 401)

    // Customer account through the same registration endpoint.
    const customer = session()
    await customer.actions.register({ email: email('customer'), password: PASSWORD, first_name: 'Claire', kind: 'customer' })
    guest.user = customer.user
    const booking = await guest.actions.bookTable(rid, { reservation_date: day, start_time: '19:00', party_size: 2, notes: 'Anniversary' })
    assert.equal(booking.status, 'pending')
    const order = await guest.actions.placeOrder(rid, { notes: 'Pickup: ASAP', items: [{ menu_item_id: dish.id, quantity: 3 }] })
    assert.equal(order.total, '37.50')
    assert.deepEqual(guest.db.orders.map((o) => o.id), [order.id])
    await assert.rejects(client.api.get(`/restaurants/${rid}/orders/`), (err) => err.status === 404)

    // The owner's workspace now lists both, with the customer's name, and confirms them.
    const team = await signIn('owner')
    await team.actions.loadRestaurant(rid)
    const seenBooking = team.db.reservations.find((r) => r.id === booking.id)
    const seenOrder = team.db.orders.find((o) => o.id === order.id)
    assert.equal(seenBooking.status, 'pending')
    assert.equal(seenOrder.customer.email, email('customer'))
    assert.equal(team.db.users.find((u) => u.id === seenOrder.customer_id).first_name, 'Claire')
    await team.actions.updateReservation(booking.id, { status: 'confirmed' })
    await team.actions.transitionOrder(order.id, 'confirmed')

    // The customer sees the updated statuses, then cancels the booking.
    client.clearTokens()
    await customer.actions.login(email('customer'), PASSWORD, 'customer')
    await guest.actions.loadMine()
    assert.equal(guest.db.reservations.find((r) => r.id === booking.id).status, 'confirmed')
    assert.equal(guest.db.orders.find((o) => o.id === order.id).status, 'confirmed')
    await guest.actions.cancelMyReservation(booking.id)
    assert.equal(guest.db.reservations.find((r) => r.id === booking.id).status, 'cancelled')
    assert.ok((await guest.actions.loadAvailability(rid, day, 2)).find((x) => x.time === '19:00').available)
  })

  test('live updates: the owner poll picks up a new customer order and the customer sees it accepted', async () => {
    const team = await signIn('owner')
    await team.actions.loadRestaurant(rid)
    assert.deepEqual(await team.actions.pollActivity(rid), { newOrders: 0, newReservations: 0 })
    const commitsBefore = team.commits
    await team.actions.pollActivity(rid)
    assert.equal(team.commits, commitsBefore, 'an unchanged fingerprint reloads nothing')

    // A customer orders from another browser.
    client.clearTokens()
    const customer = session()
    await customer.actions.login(email('customer'), PASSWORD, 'customer')
    const guest = { db: createCustomerDb(), user: customer.user }
    guest.actions = createCustomerActions(() => guest.db, () => guest.user, () => {})
    await guest.actions.loadMine()
    const order = await guest.actions.placeOrder(rid, { items: [{ menu_item_id: dish.id, quantity: 1 }] })

    // The owner's next poll reports it and the order is in the cache, pending.
    client.clearTokens()
    await team.actions.login(email('owner'), PASSWORD, 'business', false)
    const { newOrders } = await team.actions.pollActivity(rid)
    assert.equal(newOrders, 1)
    assert.equal(team.db.orders.find((o) => o.id === order.id).status, 'pending')
    await team.actions.transitionOrder(order.id, 'confirmed')

    // The customer's next read reports the status change.
    client.clearTokens()
    await customer.actions.login(email('customer'), PASSWORD, 'customer')
    const updates = await guest.actions.loadMine()
    assert.deepEqual(updates.orders.map((o) => [o.id, o.status]), [[order.id, 'confirmed']])
  })

  test('restaurant listing, service rules and opening hours are stored and shape the public listing', async () => {
    const team = await signIn('owner')
    const hours = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day, i) => ({ day, open: i < 6, from: '11:00', to: '23:00' }))
    await team.actions.updateRestaurant(rid, {
      currency: 'RWF',
      listing: { cuisine: 'Rwandan', price_level: 3, neighborhood: 'Kimihurura', image: 'https://example.com/cover.jpg', tags: ['Grill', 'grill', 'Outdoor'] },
      settings: { hours, sitting: '90', autoConfirm: false, onlineOrders: true, lateAfter: '45' },
    })
    const r = team.db.restaurants.find((x) => x.id === rid)
    assert.equal(r.currency, 'RWF')
    assert.deepEqual(r.listing.tags, ['Grill', 'Outdoor'])
    assert.equal(r.listing.price_level, 3)
    assert.equal(r.settings.sitting, '90')
    assert.equal(r.settings.lateAfter, '45')
    // Closed days keep no times on the server, so only the open days round-trip exactly.
    assert.deepEqual(r.settings.hours.slice(0, 6), hours.slice(0, 6))
    assert.equal(r.settings.hours[6].open, false)
    assert.equal(r.listing.opening_hours, 'Mon–Sat 11:00–23:00')

    client.clearTokens()
    const guest = { db: createCustomerDb(), user: null }
    guest.actions = createCustomerActions(() => guest.db, () => guest.user, () => {})
    await guest.actions.loadRestaurants()
    const listed = guest.db.restaurants.find((x) => x.id === rid)
    assert.equal(listed.listing.neighborhood, 'Kimihurura')
    assert.equal(listed.listing.image, 'https://example.com/cover.jpg')
    // Closed on Sunday: nothing to book. Open Monday: the last seating is an hour before closing.
    assert.ok((await guest.actions.loadAvailability(rid, nextWeekday(6), 2)).every((x) => !x.available))
    const monday = (await guest.actions.loadAvailability(rid, nextWeekday(0), 2)).map((x) => x.time)
    assert.equal(monday[0], '11:00')
    assert.equal(monday.at(-1), '22:00')
  })

  test('account: profile, notification preferences and signing out other sessions', async () => {
    const team = await signIn('owner')
    const user = await team.actions.updateProfile({ first_name: 'Ida', phone: '+250 788 000 111' })
    assert.equal(user.phone, '+250 788 000 111')
    assert.equal(team.user.phone, '+250 788 000 111')
    await assert.rejects(team.actions.updateProfile({ email: email('elsewhere') }), (err) => err.status === 400 && /current password/i.test(err.message))
    const prefs = await team.actions.savePreferences({ notifications: { digest: true, stock: false } })
    assert.equal(prefs.notifications.digest, true)
    assert.equal((await team.actions.loadPreferences()).notifications.stock, false)

    const before = globalThis.sessionStorage.getItem('rms.refresh')
    await team.actions.revokeOtherSessions()
    assert.notEqual(globalThis.sessionStorage.getItem('rms.refresh'), before)
    assert.equal((await client.api.get('/auth/me/')).id, user.id, 'this browser stays signed in')
    await assert.rejects(client.request('POST', '/auth/token/refresh/', { body: { refresh: before }, auth: false }), (err) => err.status === 401)
  })

  test('two-step verification: sign-in asks for the authenticator code once it is on', async () => {
    client.clearTokens()
    const s = session()
    await s.actions.register({ email: email('twofa'), password: PASSWORD, first_name: 'Tess' })
    const { secret, otpauth_url } = await s.actions.startTwoFactor()
    assert.match(otpauth_url, /^otpauth:\/\/totp\//)
    await assert.rejects(s.actions.enableTwoFactor('000000'), (err) => err.status === 400)
    await s.actions.enableTwoFactor(totp(secret))
    assert.equal(s.user.two_factor_enabled, true)

    client.clearTokens()
    const again = session()
    await assert.rejects(again.actions.login(email('twofa'), PASSWORD, 'business', false), (err) => 'otp' in err.fields)
    await assert.rejects(again.actions.login(email('twofa'), PASSWORD, 'business', false, '123456'), (err) => 'otp' in err.fields)
    const user = await again.actions.login(email('twofa'), PASSWORD, 'business', false, totp(secret, 1))
    assert.equal(user.email, email('twofa'))
  })

  test('refunds: recorded once per key, capped at what was paid, and required before cancelling a paid order', async () => {
    const team = await signIn('owner')
    await team.actions.loadRestaurant(rid)
    const order = await team.actions.createOrder(rid, { items: [{ menu_item_id: dish.id, quantity: 2 }] })
    await team.actions.transitionOrder(order.id, 'confirmed')
    const payment = await team.actions.recordPayment(order.id, { amount: 25, payment_method: 'cash' })
    await assert.rejects(team.actions.transitionOrder(order.id, 'cancelled'), (err) => /refund/i.test(err.message))

    const key = crypto.randomUUID()
    await team.actions.recordRefund(order.id, { payment_id: payment.id, amount: 10, reason: 'Dish returned', idempotency_key: key })
    await team.actions.recordRefund(order.id, { payment_id: payment.id, amount: 10, reason: 'Dish returned', idempotency_key: key })
    assert.equal(team.db.refunds.filter((x) => x.order_id === order.id).length, 1)
    await assert.rejects(team.actions.recordRefund(order.id, { payment_id: payment.id, amount: 20, reason: 'Too much' }), (err) => err.status === 400)
    const summary = await client.api.get(`/restaurants/${rid}/orders/${order.id}/payment-summary/`)
    assert.equal(summary.refunded_total, '10.00')
    assert.equal(summary.net_paid_total, '15.00')

    await team.actions.recordRefund(order.id, { payment_id: payment.id, amount: 15, reason: 'Order cancelled' })
    assert.equal((await team.actions.transitionOrder(order.id, 'cancelled')).status, 'cancelled')
  })

  test('order items can be added, changed and removed until the order is paid', async () => {
    const team = await signIn('owner')
    await team.actions.loadRestaurant(rid)
    const order = await team.actions.createOrder(rid, { items: [{ menu_item_id: dish.id, quantity: 1 }] })
    await team.actions.addOrderItem(order.id, { menu_item_id: dish.id, quantity: 1 })
    let current = team.db.orders.find((o) => o.id === order.id)
    const added = current.items.find((i) => i.id !== order.items[0].id) ?? current.items[0]
    await team.actions.updateOrderItem(order.id, added.id, 3)
    current = team.db.orders.find((o) => o.id === order.id)
    assert.equal(current.items.reduce((n, i) => n + i.quantity, 0), current.items.length === 1 ? 3 : 4)
    if (current.items.length > 1) await team.actions.removeOrderItem(order.id, order.items[0].id)
    current = team.db.orders.find((o) => o.id === order.id)
    assert.equal(current.total, '37.50')
    await team.actions.recordPayment(order.id, { amount: 5, payment_method: 'card' })
    await assert.rejects(team.actions.updateOrderItem(order.id, current.items[0].id, 1), (err) => err.status === 400)
  })

  test('inventory reorder level is stored and drives the low-stock status', async () => {
    const team = await signIn('owner')
    await team.actions.loadRestaurant(rid)
    const item = await team.actions.saveInventoryItem(rid, { name: 'Charcoal', unit: 'kg', reorder_level: '5' })
    assert.equal(item.reorder_level, '5.000')
    assert.equal(team.db.inventory.find((i) => i.id === item.id).reorder_level, '5.000')
    await team.actions.saveInventoryItem(rid, { name: 'Charcoal', reorder_level: '' }, item.id)
    assert.equal(team.db.inventory.find((i) => i.id === item.id).reorder_level, null)
  })

  test('guest account: favourites, cancelling an order, moving a booking, payments with refunds, and reviews', async () => {
    client.clearTokens()
    const customer = session()
    await customer.actions.login(email('customer'), PASSWORD, 'customer')
    const guest = { db: createCustomerDb(), user: customer.user }
    guest.actions = createCustomerActions(() => guest.db, () => guest.user, () => {})
    await guest.actions.loadRestaurants()
    await guest.actions.loadMine()

    await guest.actions.toggleFavorite(rid)
    assert.deepEqual((await client.api.get('/me/favorites/')).restaurant_ids, [rid])
    await guest.actions.toggleFavorite(rid)
    assert.deepEqual((await client.api.get('/me/favorites/')).restaurant_ids, [])
    const prefs = await guest.actions.savePreferences({ cuisines: ['Asian', 'Pizza'] })
    assert.deepEqual(prefs.cuisines, ['Asian', 'Pizza'])

    const withdrawn = await guest.actions.placeOrder(rid, { items: [{ menu_item_id: dish.id, quantity: 1 }] })
    await guest.actions.cancelMyOrder(withdrawn.id)
    assert.equal(guest.db.orders.find((o) => o.id === withdrawn.id).status, 'cancelled')

    const day = nextWeekday(1)
    const booking = await guest.actions.bookTable(rid, { reservation_date: day, start_time: '19:00', party_size: 2 })
    const slots = await guest.actions.loadRescheduleAvailability(booking.id, day, 4)
    assert.ok(slots.find((x) => x.time === '20:00').available)
    await guest.actions.rescheduleReservation(booking.id, { start_time: '20:00', party_size: 4 })
    const moved = guest.db.reservations.find((r) => r.id === booking.id)
    assert.equal(String(moved.start_time).slice(0, 5), '20:00')
    assert.equal(moved.party_size, 4)

    assert.ok(!guest.db.reviewable.includes(rid) || guest.db.orders.some((o) => ['served', 'completed'].includes(o.status)))
    await assert.rejects(guest.actions.postReview(rid, { rating: 5 }), (err) => err.status === 400 || err.status === 403)

    // The restaurant serves and settles an order, then gives part of it back.
    const order = await guest.actions.placeOrder(rid, { items: [{ menu_item_id: dish.id, quantity: 2 }] })
    const team = await signIn('owner')
    await team.actions.loadRestaurant(rid)
    for (const step of ['confirmed', 'preparing', 'ready', 'served']) await team.actions.transitionOrder(order.id, step)
    const payment = await team.actions.recordPayment(order.id, { amount: 25, payment_method: 'mobile_money' })
    await team.actions.recordRefund(order.id, { payment_id: payment.id, amount: 5, reason: 'Late order' })

    client.clearTokens()
    await customer.actions.login(email('customer'), PASSWORD, 'customer')
    const fresh = { db: createCustomerDb(), user: customer.user }
    fresh.actions = createCustomerActions(() => fresh.db, () => fresh.user, () => {})
    await fresh.actions.loadRestaurants()
    await fresh.actions.loadMine()
    const record = fresh.db.payments.find((p) => p.id === payment.id)
    assert.equal(record.currency, 'RWF')
    assert.equal(record.refunded_amount, '5.00')
    assert.ok(fresh.db.reviewable.includes(rid))

    await fresh.actions.postReview(rid, { rating: 4, comment: 'Great brochettes' })
    await fresh.actions.postReview(rid, { rating: 5, comment: 'Even better the second time' })
    assert.equal(fresh.db.myReviews.filter((r) => r.restaurant_id === rid).length, 1)
    const listed = fresh.db.restaurants.find((r) => r.id === rid)
    assert.equal(listed.listing.rating, 5)
    assert.equal(listed.listing.review_count, 1)
    assert.equal(fresh.db.reviews[rid][0].author, 'Claire')
    await fresh.actions.deleteReview(fresh.db.myReviews[0])
    assert.equal(fresh.db.restaurants.find((r) => r.id === rid).listing.review_count, 0)
  })

  test('platform status is public and the admin API refuses accounts that are not administrators', async () => {
    const status = await client.request('GET', '/platform/status/', { auth: false })
    assert.equal(status.maintenance, false)
    await signIn('owner')
    await assert.rejects(client.api.get('/admin/users/'), (err) => err.status === 403)
  })

  test('registration refuses a mismatched password confirmation; Google sign-in rejects bad tokens', async () => {
    const email = `confirm-${Date.now()}@example.com`
    await assert.rejects(
      client.request('POST', '/auth/register/', { body: { email, password: PASSWORD, password_confirm: `${PASSWORD}x` }, auth: false }),
      (err) => err.status === 400 && Boolean(err.fields.password_confirm),
    )
    await assert.rejects(client.request('POST', '/auth/token/', { body: { email, password: PASSWORD }, auth: false }), (err) => err.status === 401)
    // Without GOOGLE_OAUTH_CLIENT_IDS the endpoint is off (503); with it, a forged token is refused (400).
    const status = await client.request('GET', '/platform/status/', { auth: false })
    assert.equal(typeof status.google_client_id, 'string')
    await assert.rejects(
      client.request('POST', '/auth/google/', { body: { credential: 'not-a-google-token' }, auth: false }),
      (err) => (status.google_client_id ? err.status === 400 : err.status === 503),
    )
  })

  test('logout blacklists the refresh token', async () => {
    await signIn('owner')
    const refresh = globalThis.sessionStorage.getItem('rms.refresh')
    await client.api.post('/auth/logout/', { refresh })
    client.clearTokens()
    await assert.rejects(client.request('POST', '/auth/token/refresh/', { body: { refresh }, auth: false }), (err) => err.status === 401)
  })
})
