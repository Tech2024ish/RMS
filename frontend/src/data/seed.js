import { addDays, toISODate } from '../utils/format'
/*
 * Deterministic demo data. Everything is generated relative to "today" so the
 * dashboards always show a believable, recent operating history.
 */

export const DEMO_PASSWORD = 'demo1234'
export const DB_VERSION = 5

// Small seeded PRNG so the demo is identical on every load.
function rng(seed) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

const img = (id) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=900&q=70`

const RESTAURANT_SPECS = [
  {
    name: 'Olea Kitchen & Bar',
    description: 'Seasonal Mediterranean plates, wood-fired breads and a natural wine list.',
    address: '14 Harbour Street, Lisbon',
    phone: '+351 21 555 0142',
    owner: 1,
    listing: {
      cuisine: 'Mediterranean',
      price_level: 3,
      rating: 4.8,
      review_count: 1284,
      neighborhood: 'Cais do Sodré',
      image: img('photo-1414235077428-338989a2e8c0'),
      accepts_reservations: true,
      opening_hours: '12:00 – 23:00',
      tags: ['Wine bar', 'Outdoor seating', 'Vegetarian friendly'],
    },
    menu: [
      ['Small plates', 'To share, or not.', [
        ['Whipped feta, hot honey', 'Sourdough, oregano, chilli honey', 9.5],
        ['Charred octopus', 'Smoked paprika, potato, salsa verde', 16],
        ['Burrata & heirloom tomato', 'Basil oil, aged balsamic', 13],
        ['Lamb kofta', 'Tahini yoghurt, pickled shallot', 12],
      ]],
      ['Mains', 'From the wood fire.', [
        ['Whole grilled sea bream', 'Lemon, capers, herb salad', 28],
        ['Slow-roast lamb shoulder', 'Freekeh, pomegranate, mint', 31],
        ['Wild mushroom orzo', 'Parmesan, thyme, truffle oil', 21],
        ['Ribeye 300g', 'Chimichurri, fries', 36],
      ]],
      ['Desserts', '', [
        ['Olive oil cake', 'Citrus, mascarpone', 9],
        ['Pistachio semifreddo', 'Rose, honeycomb', 10],
      ]],
      ['Drinks', 'Natural wines and house cocktails.', [
        ['House red (glass)', 'Douro, Portugal', 8],
        ['Olea spritz', 'Bitter orange, prosecco, olive', 11],
        ['Fresh lemonade', 'Mint, lemon, sparkling water', 5],
      ]],
    ],
  },
  {
    name: 'Harbor Noodle House',
    description: 'Hand-pulled noodles and slow broths, open late.',
    address: '220 Pier Avenue, Lisbon',
    phone: '+351 21 555 0199',
    owner: 1,
    listing: {
      cuisine: 'Asian',
      price_level: 2,
      rating: 4.6,
      review_count: 862,
      neighborhood: 'Alcântara',
      image: img('photo-1552566626-52f8b828add9'),
      accepts_reservations: true,
      opening_hours: '11:30 – 00:00',
      tags: ['Late night', 'Quick bites'],
    },
    menu: [
      ['Noodles', '', [
        ['Beef brisket noodle soup', '12-hour broth, hand-pulled noodles', 15],
        ['Dan dan noodles', 'Sesame, chilli oil, pork', 13],
        ['Garlic chive dumplings (8)', 'Black vinegar, chilli', 9],
      ]],
      ['Rice', '', [
        ['Crispy pork belly rice', 'Pickles, soft egg', 14],
        ['Mapo tofu', 'Sichuan pepper, steamed rice', 12],
      ]],
    ],
  },
  { name: 'Saffron & Smoke', description: 'Modern Indian grill with tandoor classics.', address: '9 Rua Augusta, Lisbon', phone: '+351 21 555 0110', owner: 5,
    listing: { cuisine: 'Indian', price_level: 2, rating: 4.7, review_count: 645, neighborhood: 'Baixa', image: img('photo-1517248135467-4c7edcad34c4'), accepts_reservations: true, opening_hours: '12:00 – 22:30', tags: ['Spicy', 'Family style'] },
    menu: [['Tandoor', '', [['Chicken tikka', 'Mint chutney', 14], ['Paneer shashlik', 'Peppers, onion', 12]]], ['Curries', '', [['Butter chicken', 'Tomato, cream, fenugreek', 16], ['Dal makhani', 'Black lentils, butter', 11]]]] },
  { name: 'Verde Garden Café', description: 'Plant-forward brunch, bowls and specialty coffee.', address: '41 Avenida da Liberdade, Lisbon', phone: '+351 21 555 0177', owner: 5,
    listing: { cuisine: 'Healthy', price_level: 2, rating: 4.5, review_count: 412, neighborhood: 'Liberdade', image: img('photo-1555396273-367ea4eb4db5'), accepts_reservations: false, opening_hours: '08:00 – 17:00', tags: ['Brunch', 'Vegan options', 'Coffee'] },
    menu: [['Bowls', '', [['Green goddess bowl', 'Quinoa, avocado, greens', 12], ['Harissa chickpea bowl', 'Roast veg, tahini', 11.5]]], ['Coffee', '', [['Flat white', 'Single origin', 3.8], ['Iced oat latte', '', 4.5]]]] },
  { name: 'Ember Pizza Co.', description: 'Neapolitan-style pizza from a 480°C oven.', address: '3 Largo do Carmo, Lisbon', phone: '+351 21 555 0133', owner: 6,
    listing: { cuisine: 'Pizza', price_level: 1, rating: 4.4, review_count: 1520, neighborhood: 'Chiado', image: img('photo-1565299624946-b28f40a0ae38'), accepts_reservations: true, opening_hours: '12:00 – 23:30', tags: ['Takeaway', 'Kids friendly'] },
    menu: [['Pizza', '', [['Margherita', 'San Marzano, fior di latte, basil', 11], ['Diavola', 'Spicy salami, chilli honey', 13.5], ['Funghi', 'Mushroom, garlic, thyme', 12.5]]]] },
  { name: 'Kaito Sushi Counter', description: 'Omakase-style counter with daily fish from the market.', address: '57 Rua da Rosa, Lisbon', phone: '+351 21 555 0188', owner: 6,
    listing: { cuisine: 'Japanese', price_level: 4, rating: 4.9, review_count: 318, neighborhood: 'Bairro Alto', image: img('photo-1579584425555-c3ce17fd4351'), accepts_reservations: true, opening_hours: '18:00 – 23:00', tags: ['Omakase', 'Counter seating'] },
    menu: [['Nigiri', '', [['Otoro', 'Fatty tuna', 9], ['Hamachi', 'Yellowtail, yuzu', 6]]], ['Omakase', '', [['Chef omakase (14 pieces)', 'Seasonal selection', 85]]]] },
  { name: 'The Copper Grill', description: 'Dry-aged steaks and classic sides.', address: '18 Praça do Comércio, Lisbon', phone: '+351 21 555 0121', owner: 7, review_state: 'pending_review',
    listing: { cuisine: 'Steakhouse', price_level: 4, rating: 4.3, review_count: 96, neighborhood: 'Baixa', image: img('photo-1559339352-11d035aa65de'), accepts_reservations: true, opening_hours: '18:00 – 23:30', tags: ['Steak', 'Private dining'] },
    menu: [['Steaks', '', [['Dry-aged sirloin', '350g', 38], ['Fillet', '250g', 42]]]] },
  { name: 'Burger Atelier', description: 'Smash burgers, crinkle fries, thick shakes.', address: '88 Rua do Ouro, Lisbon', phone: '+351 21 555 0166', owner: 7,
    listing: { cuisine: 'Burgers', price_level: 1, rating: 4.2, review_count: 2210, neighborhood: 'Baixa', image: img('photo-1568901346375-23c9450c58cd'), accepts_reservations: false, opening_hours: '11:00 – 23:00', tags: ['Quick bites', 'Takeaway'] },
    menu: [['Burgers', '', [['Double smash', 'American cheese, pickles', 11], ['Crispy chicken', 'Hot sauce, slaw', 10.5]]], ['Sides', '', [['Crinkle fries', '', 4], ['Vanilla shake', '', 5.5]]]] },
]

const FIRST = ['Amara', 'Daniel', 'Lucía', 'Kenji', 'Priya', 'Tomás', 'Hannah', 'Yusuf', 'Chloé', 'Mateo', 'Ines', 'Noah', 'Aisha', 'Lars', 'Mei', 'Rafael']
const LAST = ['Okafor', 'Mensah', 'García', 'Tanaka', 'Raman', 'Silva', 'Becker', 'Demir', 'Laurent', 'Rossi', 'Costa', 'Murphy', 'Bello', 'Nilsen', 'Chen', 'Alves']

export function createSeed() {
  const rand = rng(42)
  const pick = (arr) => arr[Math.floor(rand() * arr.length)]
  // Dishes get a stable popularity so best-seller lists look like a real menu.
  const popularity = new Map()
  const pickDish = (menu) => {
    const weights = menu.map((m) => {
      if (!popularity.has(m.id)) popularity.set(m.id, 0.15 + rand() ** 2 * 3)
      return popularity.get(m.id)
    })
    let roll = rand() * weights.reduce((a, b) => a + b, 0)
    for (let i = 0; i < menu.length; i++) {
      roll -= weights[i]
      if (roll <= 0) return menu[i]
    }
    return menu[menu.length - 1]
  }
  const now = new Date()
  const iso = (d) => d.toISOString()
  let seq = 1000
  const nextId = () => ++seq

  const daysAgo = (n, hour = 12, minute = 0) => {
    const d = addDays(now, -n)
    d.setHours(hour, minute, 0, 0)
    return d
  }

  // users ---------------------------------------------------------------
  const user = (id, first, last, email, kind, joinedDaysAgo) => ({
    id,
    email,
    first_name: first,
    last_name: last,
    password: DEMO_PASSWORD,
    kind,
    is_active: true,
    last_login: iso(daysAgo(Math.floor(rand() * 5), 9 + Math.floor(rand() * 9))),
    date_joined: iso(daysAgo(joinedDaysAgo)),
    updated_at: iso(daysAgo(2)),
  })

  const users = [
    user(1, 'Amara', 'Okafor', 'owner@restaurantos.demo', 'business', 420),
    user(2, 'Daniel', 'Mensah', 'daniel.mensah@olea.demo', 'business', 380),
    user(3, 'Lucía', 'García', 'lucia.garcia@olea.demo', 'business', 300),
    user(4, 'Kenji', 'Tanaka', 'kenji.tanaka@olea.demo', 'business', 210),
    user(5, 'Priya', 'Raman', 'priya@saffronsmoke.demo', 'business', 260),
    user(6, 'Marco', 'Rossi', 'marco@emberpizza.demo', 'business', 190),
    user(7, 'Hannah', 'Becker', 'hannah@coppergrill.demo', 'business', 12),
    user(8, 'Yusuf', 'Demir', 'yusuf.demir@olea.demo', 'business', 90),
    user(9, 'Chloé', 'Laurent', 'chloe.laurent@olea.demo', 'business', 40),
    user(20, 'Sofia', 'Martins', 'customer@restaurantos.demo', 'customer', 150),
    user(90, 'Platform', 'Admin', 'admin@restaurantos.demo', 'admin', 600),
    user(91, 'Ines', 'Costa', 'ines.costa@restaurantos.demo', 'admin', 500),
  ]
  for (let i = 0; i < 26; i++) {
    const first = pick(FIRST)
    const last = pick(LAST)
    users.push(user(30 + i, first, last, `${first}.${last}${i}@mail.demo`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), 'customer', 5 + Math.floor(rand() * 400)))
  }
  users.find((u) => u.id === 33).is_active = false

  // restaurants, menus --------------------------------------------------
  const restaurants = []
  const categories = []
  const items = []
  RESTAURANT_SPECS.forEach((spec, index) => {
    const rid = index + 1
    restaurants.push({
      id: rid,
      name: spec.name,
      description: spec.description,
      address: spec.address,
      phone: spec.phone,
      is_active: true,
      owner_id: spec.owner,
      review_state: spec.review_state ?? 'approved',
      listing: spec.listing,
      created_at: iso(daysAgo(spec.review_state === 'pending_review' ? 3 : 200 + index * 20)),
      updated_at: iso(daysAgo(4)),
    })
    spec.menu.forEach(([catName, catDesc, dishes], position) => {
      const cid = nextId()
      categories.push({
        id: cid,
        restaurant: rid,
        name: catName,
        description: catDesc,
        position,
        is_active: true,
        created_at: iso(daysAgo(180)),
        updated_at: iso(daysAgo(10)),
      })
      dishes.forEach(([name, description, price]) => {
        items.push({
          id: nextId(),
          category: cid,
          name,
          description,
          price: price.toFixed(2),
          is_available: rand() > 0.08,
          created_at: iso(daysAgo(170)),
          updated_at: iso(daysAgo(8)),
        })
      })
    })
  })

  // memberships ---------------------------------------------------------
  const memberships = []
  const addMember = (restaurant_id, user_id, role, ago) => {
    const u = users.find((x) => x.id === user_id)
    memberships.push({ id: nextId(), restaurant_id, user_id, email: u.email, role, created_at: iso(daysAgo(ago)), updated_at: iso(daysAgo(ago)) })
  }
  restaurants.forEach((r) => addMember(r.id, r.owner_id, 'owner', 200))
  addMember(1, 2, 'manager', 380)
  addMember(1, 3, 'staff', 300)
  addMember(1, 4, 'staff', 210)
  addMember(1, 8, 'staff', 90)
  addMember(1, 9, 'staff', 40)
  addMember(2, 2, 'manager', 200)
  addMember(2, 4, 'staff', 150)

  // tables --------------------------------------------------------------
  const tables = []
  restaurants.forEach((r) => {
    const count = r.id === 1 ? 16 : r.id === 2 ? 10 : 6
    for (let n = 1; n <= count; n++) {
      const capacity = [2, 2, 4, 4, 4, 6, 8][n % 7]
      tables.push({
        id: nextId(),
        restaurant_id: r.id,
        table_number: n,
        capacity,
        status: 'available',
        created_at: iso(daysAgo(190)),
        updated_at: iso(daysAgo(1)),
      })
    }
  })
  const olea = tables.filter((t) => t.restaurant_id === 1)
  ;[2, 5, 6, 9, 11, 14].forEach((i) => (olea[i].status = 'occupied'))
  ;[3, 12].forEach((i) => (olea[i].status = 'reserved'))
  olea[15].status = 'inactive'

  // reservations --------------------------------------------------------
  const reservations = []
  const customerIds = users.filter((u) => u.kind === 'customer').map((u) => u.id)
  restaurants.slice(0, 3).forEach((r) => {
    const rTables = tables.filter((t) => t.restaurant_id === r.id && t.status !== 'inactive')
    for (let day = -14; day <= 14; day++) {
      const perDay = r.id === 1 ? 4 + Math.floor(rand() * 5) : 1 + Math.floor(rand() * 3)
      for (let k = 0; k < perDay; k++) {
        const table = pick(rTables)
        const hour = pick([12, 13, 19, 19, 20, 20, 21])
        const minute = pick([0, 30])
        const date = addDays(now, day)
        let status
        if (day < 0) status = rand() > 0.12 ? 'completed' : 'cancelled'
        else if (day === 0) status = rand() > 0.3 ? 'confirmed' : 'pending'
        else status = rand() > 0.45 ? 'confirmed' : rand() > 0.1 ? 'pending' : 'cancelled'
        const created = daysAgo(Math.max(1, -day + 3 + Math.floor(rand() * 10)))
        reservations.push({
          id: nextId(),
          restaurant_id: r.id,
          table_id: table.id,
          table_number: table.table_number,
          customer_id: day === 2 && k === 0 && r.id === 1 ? 20 : pick(customerIds),
          reservation_date: toISODate(date),
          start_time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`,
          end_time: `${String(hour + 2).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`,
          party_size: Math.max(1, Math.min(table.capacity, 1 + Math.floor(rand() * table.capacity))),
          status,
          notes: rand() > 0.75 ? pick(['Anniversary dinner', 'Window seat if possible', 'One guest is gluten-free', 'High chair needed', 'Business dinner']) : '',
          created_at: iso(created),
          updated_at: iso(created),
        })
      }
    }
  })

  // orders & payments ---------------------------------------------------
  const orders = []
  const payments = []
  const methods = ['card', 'card', 'card', 'mobile_money', 'cash', 'bank_transfer']
  restaurants.slice(0, 6).forEach((r) => {
    const menu = items.filter((i) => categories.find((c) => c.id === i.category)?.restaurant === r.id)
    const rTables = tables.filter((t) => t.restaurant_id === r.id)
    for (let day = 60; day >= 0; day--) {
      const weekend = [5, 6].includes(daysAgo(day).getDay())
      const base = r.id === 1 ? 14 : r.id === 2 ? 9 : 4
      const count = Math.round(base * (weekend ? 1.4 : 1) * (0.75 + rand() * 0.5))
      for (let k = 0; k < count; k++) {
        const created = daysAgo(day, pick([12, 13, 13, 14, 19, 20, 20, 21, 22]), Math.floor(rand() * 60))
        if (created > now) continue
        const lines = []
        const lineCount = 1 + Math.floor(rand() * 4)
        for (let l = 0; l < lineCount; l++) {
          const mi = pickDish(menu)
          const qty = 1 + Math.floor(rand() * 3)
          lines.push({
            id: nextId(),
            menu_item_id: mi.id,
            item_name: mi.name,
            unit_price: mi.price,
            quantity: qty,
            line_total: (Number(mi.price) * qty).toFixed(2),
            created_at: iso(created),
            updated_at: iso(created),
          })
        }
        const total = lines.reduce((s, l) => s + Number(l.line_total), 0).toFixed(2)
        let status
        const ageMinutes = (now.getTime() - created.getTime()) / 60000
        if (ageMinutes < 25) status = pick(['pending', 'confirmed', 'preparing'])
        else if (ageMinutes < 60) status = pick(['preparing', 'ready', 'served'])
        else if (ageMinutes < 180 && day === 0) status = pick(['served', 'completed'])
        else status = rand() > 0.06 ? 'completed' : 'cancelled'
        const id = nextId()
        orders.push({
          id,
          restaurant_id: r.id,
          table_id: rand() > 0.2 ? pick(rTables).id : null,
          reservation_id: null,
          customer_id: rand() > 0.5 ? pick(customerIds) : null,
          status,
          notes: rand() > 0.85 ? pick(['No onions', 'Allergy: nuts', 'Birthday — bring candle', 'Extra spicy']) : '',
          subtotal: total,
          total,
          items: lines,
          created_at: iso(created),
          updated_at: iso(created),
        })
        const paidRoll = rand()
        if (status === 'completed' || (status === 'served' && paidRoll > 0.5)) {
          const partial = status === 'served' || paidRoll > 0.97
          payments.push({
            id: nextId(),
            order_id: id,
            restaurant_id: r.id,
            amount: partial ? (Number(total) / 2).toFixed(2) : total,
            payment_method: pick(methods),
            status: 'completed',
            reference: rand() > 0.5 ? `TXN-${Math.floor(rand() * 900000 + 100000)}` : '',
            recorded_by_id: pick([1, 2, 3, 4]),
            created_at: iso(new Date(created.getTime() + 50 * 60000)),
          })
        }
      }
    }
  })
  // Live service: a few tickets in every stage so the kitchen board is never empty.
  ;[
    [1, 3, 'pending'], [1, 6, 'pending'], [1, 9, 'confirmed'], [1, 13, 'confirmed'], [1, 17, 'preparing'], [1, 21, 'preparing'],
    [1, 26, 'preparing'], [1, 32, 'ready'], [1, 38, 'ready'], [1, 47, 'served'], [1, 58, 'served'],
    [2, 5, 'pending'], [2, 15, 'preparing'], [2, 29, 'ready'], [2, 44, 'served'],
  ].forEach(([rid, minutesAgo, status]) => {
    const menu = items.filter((i) => categories.find((c) => c.id === i.category)?.restaurant === rid && i.is_available)
    const tablesHere = tables.filter((t) => t.restaurant_id === rid && t.status === 'occupied')
    const created = new Date(now.getTime() - minutesAgo * 60000)
    const lines = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => {
      const mi = pickDish(menu)
      const qty = 1 + Math.floor(rand() * 2)
      return { id: nextId(), menu_item_id: mi.id, item_name: mi.name, unit_price: mi.price, quantity: qty, line_total: (Number(mi.price) * qty).toFixed(2), created_at: iso(created), updated_at: iso(created) }
    })
    const total = lines.reduce((s, l) => s + Number(l.line_total), 0).toFixed(2)
    orders.push({
      id: nextId(),
      restaurant_id: rid,
      table_id: tablesHere.length && rand() > 0.15 ? pick(tablesHere).id : null,
      reservation_id: null,
      customer_id: null,
      status,
      notes: rand() > 0.75 ? pick(['No onions', 'Allergy: nuts', 'Extra spicy', 'Sauce on the side']) : '',
      subtotal: total,
      total,
      items: lines,
      created_at: iso(created),
      updated_at: iso(created),
    })
  })

  // The demo customer has a recent history at Olea.
  orders
    .filter((o) => o.restaurant_id === 1 && o.status === 'completed')
    .slice(-4)
    .forEach((o) => (o.customer_id = 20))

  // inventory -----------------------------------------------------------
  const inventory = []
  const movements = []
  const stock = [
    ['Extra virgin olive oil', 'l', 40, 6],
    ['Sea bream (whole)', 'each', 30, 22],
    ['Octopus', 'kg', 18, 2.5],
    ['Burrata', 'each', 40, 9],
    ['Heirloom tomatoes', 'kg', 25, 11],
    ['Lamb shoulder', 'kg', 30, 14],
    ['Arborio / orzo', 'kg', 20, 16],
    ['Feta', 'kg', 12, 1.2],
    ['House red wine', 'l', 60, 38],
    ['Prosecco', 'l', 36, 4],
    ['Lemons', 'each', 200, 140],
    ['Sourdough flour', 'kg', 50, 31],
  ]
  stock.forEach(([name, unit, received, balance], index) => {
    const id = nextId()
    inventory.push({ id, restaurant_id: 1, name, unit, is_active: true, created_at: iso(daysAgo(120)), updated_at: iso(daysAgo(1)) })
    const recordMovement = (type, delta, ago, reference = '', notes = '') =>
      movements.push({
        id: nextId(),
        item_id: id,
        item_name: name,
        restaurant_id: 1,
        movement_type: type,
        quantity_delta: delta.toFixed(3),
        unit,
        reference,
        notes,
        recorded_by_id: pick([1, 2]),
        created_at: iso(daysAgo(ago, 8 + Math.floor(rand() * 10))),
      })
    recordMovement('receipt', received, 20, `PO-${2400 + index}`, 'Weekly supplier delivery')
    const used = received - balance
    const waste = index % 4 === 2 ? Math.round(used * 0.08 * 10) / 10 : 0
    recordMovement('issue', -(used - waste) * 0.6, 12)
    recordMovement('issue', -(used - waste) * 0.4, 4)
    if (waste) recordMovement('waste', -waste, 3, '', 'Spoilage at end of service')
  })
  inventory.push({ id: nextId(), restaurant_id: 1, name: 'Truffle oil', unit: 'ml', is_active: false, created_at: iso(daysAgo(200)), updated_at: iso(daysAgo(60)) })

  // audit ---------------------------------------------------------------
  const audit = []
  const actors = users.filter((u) => [1, 2, 3, 4].includes(u.id))
  const auditKinds = [
    ['order_status_changed', 'order'],
    ['order_created', 'order'],
    ['payment_recorded', 'payment'],
    ['reservation_created', 'reservation'],
    ['reservation_updated', 'reservation'],
    ['inventory_movement_recorded', 'inventory_movement'],
    ['login', 'user'],
  ]
  for (let i = 0; i < 80; i++) {
    const actor = pick(actors)
    const [action, resource_type] = pick(auditKinds)
    const at = new Date(now.getTime() - i * (40 + rand() * 120) * 60000)
    const order = pick(orders.filter((o) => o.restaurant_id === 1))
    const metadata =
      action === 'order_status_changed'
        ? { from: 'preparing', to: 'ready', order_id: order.id }
        : action === 'payment_recorded'
          ? { amount: order.total, payment_method: pick(methods), order_id: order.id }
          : action === 'login'
            ? { ip_address: `102.22.${Math.floor(rand() * 255)}.${Math.floor(rand() * 255)}` }
            : {}
    audit.push({
      id: nextId(),
      restaurant_id: action === 'login' ? null : 1,
      actor_id: actor.id,
      actor_email: actor.email,
      actor_first_name: actor.first_name,
      actor_last_name: actor.last_name,
      action,
      resource_type,
      resource_id: String(resource_type === 'user' ? actor.id : order.id),
      created_at: iso(at),
      metadata,
    })
  }
  audit.push({
    id: nextId(), restaurant_id: 1, actor_id: 1, actor_email: users[0].email, actor_first_name: 'Amara', actor_last_name: 'Okafor',
    action: 'membership_created', resource_type: 'restaurant_membership', resource_id: '9', created_at: iso(daysAgo(40)), metadata: { role: 'staff', email: 'chloe.laurent@olea.demo' },
  })
  audit.sort((a, b) => b.created_at.localeCompare(a.created_at))

  // security ------------------------------------------------------------
  const security = [
    { id: 1, severity: 'high', kind: 'failed_login_burst', summary: '27 failed sign-ins for 3 business accounts within 10 minutes', actor_email: null, ip_address: '185.220.101.44', created_at: iso(new Date(now.getTime() - 50 * 60000)), resolved: false },
    { id: 2, severity: 'medium', kind: 'export_volume', summary: 'Unusual CSV export volume from Ember Pizza Co.', actor_email: 'marco@emberpizza.demo', ip_address: '89.152.10.7', created_at: iso(daysAgo(0, 8, 12)), resolved: false },
    { id: 3, severity: 'medium', kind: 'new_admin_device', summary: 'Administrator signed in from a new device', actor_email: 'ines.costa@restaurantos.demo', ip_address: '95.94.33.120', created_at: iso(daysAgo(1, 18)), resolved: true },
    { id: 4, severity: 'low', kind: 'role_escalation', summary: 'Staff member promoted to manager at Olea Kitchen & Bar', actor_email: 'owner@restaurantos.demo', ip_address: '102.22.41.8', created_at: iso(daysAgo(3, 11)), resolved: true },
    { id: 5, severity: 'high', kind: 'token_reuse', summary: 'Blacklisted refresh token presented after logout', actor_email: 'lars.nilsen4@mail.demo', ip_address: '45.83.64.2', created_at: iso(daysAgo(4, 22)), resolved: true },
  ]

  // contact messages from the landing page -------------------------------
  const message = (id, fields, at, status = 'new') => ({ id, phone: '', subject: '', language: 'en', status, created_at: iso(at), read_at: status === 'new' ? null : iso(at), ...fields })
  const messages = [
    message(1, { name: 'Aline Uwase', email: 'aline.uwase@mail.demo', phone: '+250 788 000 111', topic: 'sales', subject: 'Onboarding three branches', message: 'We run three cafés in Kigali. Can one owner account manage all three, with separate menus and staff for each?' }, new Date(now.getTime() - 35 * 60000)),
    message(2, { name: 'Jean-Paul Habimana', email: 'jp.habimana@mail.demo', topic: 'website_issue', subject: 'Menu photos not loading', message: 'On my phone the restaurant photos on the discover page stay blank. Android, Chrome, mobile data.', language: 'fr' }, daysAgo(0, 9, 40)),
    message(3, { name: 'Grace Mukamana', email: 'grace.m@mail.demo', topic: 'suggestion', message: 'It would help to filter restaurants by vegetarian options and to see opening hours on the card.', language: 'rw' }, daysAgo(1, 16, 5), 'read'),
    message(4, { name: 'Daniel Okoth', email: 'daniel.okoth@mail.demo', topic: 'support', subject: 'Cannot reset password', message: 'The reset email never arrived. I checked spam too.' }, daysAgo(3, 11), 'archived'),
  ]

  return {
    version: DB_VERSION,
    seq,
    users,
    restaurants,
    memberships,
    tables,
    categories,
    items,
    reservations,
    orders,
    payments,
    inventory,
    movements,
    audit,
    security,
    messages,
  }
}
