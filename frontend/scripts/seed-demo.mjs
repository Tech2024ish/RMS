/*
 * Creates presentation accounts and a small restaurant through the public API
 * (no direct database access). Safe to re-run: existing accounts are reused and
 * nothing is deleted.
 *
 *   RMS_API_URL=http://localhost:8000/api/v1 RMS_DEMO_PASSWORD=... npm run seed:demo
 */
const API = process.env.RMS_API_URL ?? 'http://localhost:8000/api/v1'
const PASSWORD = process.env.RMS_DEMO_PASSWORD
if (!PASSWORD) {
  console.error('Set RMS_DEMO_PASSWORD (it is not stored anywhere by this script).')
  process.exit(1)
}
globalThis.RMS_API_BASE_URL = API
const store = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }
}
globalThis.sessionStorage = store()
globalThis.localStorage = store()
const client = await import('../src/data/api.js')
const { createRemoteActions, createRemoteDb } = await import('../src/data/remote.js')

const ACCOUNTS = {
  owner: { email: 'owner@rms.demo', first_name: 'Grace', last_name: 'Uwase' },
  manager: { email: 'manager@rms.demo', first_name: 'Eric', last_name: 'Mugisha' },
  staff: { email: 'staff@rms.demo', first_name: 'Aline', last_name: 'Ingabire' },
  customer: { email: 'customer@rms.demo', first_name: 'Claire', last_name: 'Mukamana' },
}

for (const a of Object.values(ACCOUNTS)) {
  try {
    await client.request('POST', '/auth/register/', { body: { ...a, password: PASSWORD }, auth: false })
    console.log('registered', a.email)
  } catch (err) {
    if (!/already exists/i.test(err.message)) throw err
    console.log('exists    ', a.email)
  }
}

const s = { db: createRemoteDb(), user: null }
const actions = createRemoteActions(() => s.db, () => s.user, () => {}, (u) => (s.user = u))
await actions.login(ACCOUNTS.owner.email, PASSWORD, 'business', false)
const restaurants = await actions.loadWorkspaces()
if (restaurants.some((r) => r.name === 'Kigali Heights Grill')) {
  console.log('Demo restaurant already exists; nothing else to do.')
  process.exit(0)
}

const r = await actions.createRestaurant({ name: 'Kigali Heights Grill', description: 'Grilled brochettes, isombe and Rwandan coffee.', address: 'KG 7 Ave, Kigali', phone: '+250 788 000 111', table_count: 6 })
const rid = r.id
const menu = {
  Starters: [['Samosa trio', 'Beef and vegetable', '4.50'], ['Avocado salad', 'Tomato, onion, lime', '5.00']],
  Mains: [['Goat brochettes', 'With grilled plantain', '12.00'], ['Isombe', 'Cassava leaves, peanut', '9.50'], ['Tilapia', 'Whole grilled, chips', '15.00']],
  Drinks: [['Rwandan coffee', 'Single origin', '3.00'], ['Passion juice', 'Fresh', '2.50']],
}
const dishes = []
let position = 0
for (const [name, items] of Object.entries(menu)) {
  const c = await actions.saveCategory(rid, { name, position: position++ })
  for (const [n, description, price] of items) dishes.push(await actions.saveItem({ category: c.id, name: n, description, price }))
}
await actions.addMember(rid, { email: ACCOUNTS.manager.email, role: 'manager' })
await actions.addMember(rid, { email: ACCOUNTS.staff.email, role: 'staff' })
for (const [name, unit, qty] of [['Goat meat', 'kg', 20], ['Coffee beans', 'kg', 5], ['Plantain', 'each', 60]]) {
  const item = await actions.saveInventoryItem(rid, { name, unit })
  await actions.recordMovement(item.id, { movement_type: 'receipt', quantity_delta: qty, reference: 'Opening stock' })
}
await actions.loadRestaurant(rid)
const tables = s.db.tables.filter((t) => t.restaurant_id === rid)
const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
await actions.createReservation(rid, { table_id: tables[1].id, reservation_date: day, start_time: '19:00', end_time: '21:00', party_size: 4, guest_name: 'Jean Bosco', guest_phone: '+250 788 123 456' })
const o1 = await actions.createOrder(rid, { table_id: tables[0].id, items: [{ menu_item_id: dishes[2].id, quantity: 2 }, { menu_item_id: dishes[5].id, quantity: 2 }] })
for (const step of ['confirmed', 'preparing', 'ready', 'served']) await actions.transitionOrder(o1.id, step)
await actions.recordPayment(o1.id, { amount: o1.total, payment_method: 'mobile_money', reference: 'MOMO-1001', idempotency_key: crypto.randomUUID() })
await actions.transitionOrder(o1.id, 'completed')
await actions.createOrder(rid, { table_id: tables[2].id, notes: 'No chilli', items: [{ menu_item_id: dishes[3].id, quantity: 1 }] })
console.log(`Seeded restaurant #${rid} "${r.name}" with menu, tables, team, stock, a reservation and orders.`)
