/*
 * End-to-end integration tests: the real frontend data layer (src/data/api.js
 * and src/data/remote.js) against a running RMS backend and its database.
 *
 *   RMS_API_URL=http://localhost:8000/api/v1 node --test tests/
 *
 * Every run registers fresh accounts with unique emails and creates its own
 * restaurant, so it never changes existing data.
 */
import assert from 'node:assert/strict'
import { before, describe, test } from 'node:test'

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

  test('logout blacklists the refresh token', async () => {
    await signIn('owner')
    const refresh = globalThis.sessionStorage.getItem('rms.refresh')
    await client.api.post('/auth/logout/', { refresh })
    client.clearTokens()
    await assert.rejects(client.request('POST', '/auth/token/refresh/', { body: { refresh }, auth: false }), (err) => err.status === 401)
  })
})
