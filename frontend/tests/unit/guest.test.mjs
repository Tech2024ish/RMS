/*
 * Unit tests for the guest area's search, filters, opening hours, menu and cart rules
 * (src/features/customer/lib). No browser and no backend needed.
 *
 *   npm run test:unit
 */
import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { openAt, openState, weekdayOf } from '../../src/features/customer/lib/hours.js'
import {
  activeFilters,
  areaOptions,
  cuisineOptions,
  filterRestaurants,
  matchDishes,
  matchesQuery,
  pickedFor,
  readFilters,
  recommend,
  sortRestaurants,
  suggestions,
  tagOptions,
} from '../../src/features/customer/lib/discovery.js'
import { countDishes, filterMenu } from '../../src/features/customer/lib/menu.js'
import {
  ORDER_NOTES_LIMIT,
  orderNotes,
  pickupTimeError,
  reconcileCart,
  reorderable,
  upcomingBookings,
} from '../../src/features/customer/lib/cart.js'

const day = (open, from = '11:00', to = '22:00') => ({ open, from, to })
const EVERY_DAY = Array.from({ length: 7 }, () => day(true))
// 2026-12-16 is a Wednesday (weekday 2, Monday = 0).
const at = (time, date = '2026-12-16') => new Date(`${date}T${time}:00`)

describe('opening hours', () => {
  test('weekdays count from Monday', () => {
    assert.equal(weekdayOf(at('12:00')), 2)
    assert.equal(weekdayOf(at('12:00', '2026-12-20')), 6) // Sunday
  })

  test('unknown without published hours', () => {
    assert.deepEqual(openState(null, at('12:00')), { known: false })
  })

  test('open during service, with the closing time', () => {
    assert.deepEqual(openState(EVERY_DAY, at('12:00')), { known: true, open: true, closesAt: '22:00' })
  })

  test('closed before opening today, opening later today', () => {
    const state = openState(EVERY_DAY, at('09:30'))
    assert.equal(state.open, false)
    assert.equal(state.opensAt, '11:00')
    assert.equal(state.opensInDays, 0)
  })

  test('after closing, the next open day is found', () => {
    const hours = EVERY_DAY.map((d, i) => (i === 3 ? day(false) : d)) // closed Thursday
    const state = openState(hours, at('23:00'))
    assert.equal(state.open, false)
    assert.equal(state.opensInDays, 2)
    assert.equal(state.opensWeekday, 4)
  })

  test('service past midnight stays open into the next day', () => {
    const hours = EVERY_DAY.map(() => day(true, '18:00', '02:00'))
    assert.equal(openState(hours, at('23:30')).open, true)
    assert.equal(openState(hours, at('01:30')).open, true)
    assert.equal(openState(hours, at('03:00')).open, false)
  })

  test('closing at midnight (00:00) is open all evening', () => {
    const hours = EVERY_DAY.map(() => day(true, '11:00', '00:00'))
    assert.equal(openState(hours, at('23:59')).open, true)
    assert.equal(openState(hours, at('00:30')).open, false)
  })

  test('never open', () => {
    assert.deepEqual(openState(EVERY_DAY.map(() => day(false)), at('12:00')), { known: true, open: false })
  })

  test('openAt checks a time on the same day', () => {
    assert.equal(openAt(EVERY_DAY, '12:00', at('08:00')), true)
    assert.equal(openAt(EVERY_DAY, '23:00', at('08:00')), false)
  })
})

const restaurants = [
  { id: 1, name: 'Kigali Heights Grill', cuisine: 'Rwandan', neighborhood: 'Kacyiru', tags: ['grill'], price_level: 2, rating: 4.6, review_count: 40, accepts_reservations: true, accepts_online_orders: true, settings: { hours: EVERY_DAY } },
  { id: 2, name: 'Nyamirambo Spice House', cuisine: 'Swahili', neighborhood: 'Nyamirambo', tags: ['spicy'], price_level: 1, rating: 4.2, review_count: 12, accepts_reservations: false, accepts_online_orders: true, settings: { hours: null } },
  { id: 3, name: 'Café Neo', cuisine: 'Coffee & brunch', neighborhood: 'Kiyovu', tags: [], price_level: 3, rating: 5, review_count: 1, accepts_reservations: true, accepts_online_orders: false, settings: { hours: EVERY_DAY.map(() => day(true, '07:00', '10:00')) } },
  { id: 4, name: 'Akabanga Kitchen', cuisine: 'Rwandan', neighborhood: 'Remera', tags: [], price_level: 2, rating: 0, review_count: 0, accepts_reservations: true, accepts_online_orders: true, settings: { hours: EVERY_DAY } },
]
const ids = (list) => list.map((r) => r.id)
const filters = (query) => readFilters(new URLSearchParams(query))

describe('restaurant discovery', () => {
  test('reads filters from the URL and ignores bad values', () => {
    assert.deepEqual(filters('q=grill&price=2&rating=4&open=1&sort=rating&tags=grill,%20spicy&area=Kacyiru&saved=1'), {
      q: 'grill', cuisine: '', area: 'Kacyiru', tags: ['grill', 'spicy'], saved: true, price: 2, rating: 4, open: true, bookable: false, online: false, sort: 'rating',
    })
    assert.deepEqual(filters('price=9&rating=2&sort=nope'), { q: '', cuisine: '', area: '', tags: [], saved: false, price: 0, rating: 0, open: false, bookable: false, online: false, sort: 'recommended' })
    assert.equal(filters('sort=price').sort, 'price-asc') // links made before the sort options were split
  })

  test('lists the active filters', () => {
    assert.deepEqual(activeFilters(filters('q=x&cuisine=Rwandan&open=1&sort=name')), ['cuisine', 'open'])
    assert.deepEqual(activeFilters(filters('tags=grill&area=Remera&saved=1')), ['area', 'tags', 'saved'])
  })

  test('search ignores case and accents and matches every word', () => {
    assert.equal(matchesQuery(restaurants[2], 'cafe'), true)
    assert.equal(matchesQuery(restaurants[0], 'GRILL kacyiru'), true)
    assert.equal(matchesQuery(restaurants[0], 'grill remera'), false)
  })

  test('each filter narrows on real fields', () => {
    const noon = at('12:00')
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('cuisine=Rwandan'), noon)), [1, 4])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('price=1'), noon)), [2])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('rating=4.5'), noon)), [1, 3])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('open=1'), noon)), [1, 4]) // 2 has no hours, 3 closes at 10:00
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('bookable=1'), noon)), [1, 3, 4])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('online=1'), noon)), [1, 2, 4])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('cuisine=Rwandan&rating=4'), noon)), [1])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('area=Remera'), noon)), [4])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('tags=grill'), noon)), [1])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('tags=grill,spicy'), noon)), []) // every chosen feature must match
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('saved=1'), noon, [2, 3])), [2, 3])
    assert.deepEqual(ids(filterRestaurants(restaurants, filters('saved=1'), noon)), [])
  })

  test('sorts', () => {
    assert.deepEqual(ids(sortRestaurants(restaurants, 'recommended')), [1, 2, 3, 4]) // 5.0 from one review ranks below 4.6 from 40
    assert.deepEqual(ids(sortRestaurants(restaurants, 'rating')), [3, 1, 2, 4])
    assert.deepEqual(ids(sortRestaurants(restaurants, 'price-asc')), [2, 4, 1, 3])
    assert.deepEqual(ids(sortRestaurants(restaurants, 'price-desc')), [3, 4, 1, 2])
    assert.deepEqual(ids(sortRestaurants(restaurants, 'name')), [4, 3, 1, 2])
  })

  test('sorting does not change the list it was given', () => {
    const copy = [...restaurants]
    sortRestaurants(restaurants, 'name')
    assert.deepEqual(restaurants, copy)
  })

  test('cuisine options come from the restaurants, most common first', () => {
    assert.deepEqual(cuisineOptions(restaurants), [
      { value: 'Rwandan', count: 2 },
      { value: 'Coffee & brunch', count: 1 },
      { value: 'Swahili', count: 1 },
    ])
  })

  test('area and feature options come from the restaurants', () => {
    assert.deepEqual(areaOptions(restaurants).map((a) => a.value), ['Kacyiru', 'Kiyovu', 'Nyamirambo', 'Remera'])
    assert.deepEqual(tagOptions(restaurants), [{ value: 'grill', count: 1 }, { value: 'spicy', count: 1 }])
  })

  test('suggestions need two letters and rank prefix matches first', () => {
    assert.deepEqual(suggestions(restaurants, 'k'), [])
    const found = suggestions(restaurants, 'ki')
    assert.deepEqual(found.map((s) => s.value), ['Kigali Heights Grill', 'Akabanga Kitchen'])
    assert.equal(suggestions(restaurants, 'rwa')[0].type, 'cuisine')
  })

  test('picked for you uses the saved cuisines', () => {
    assert.deepEqual(ids(pickedFor(restaurants, ['Rwandan'])), [1, 4])
    assert.deepEqual(pickedFor(restaurants, []), [])
  })
})

const menu = [
  { id: 10, name: 'Starters', items: [
    { id: 1, name: 'Sambusa Trio', description: 'Beef and vegetable', price: '4.50', is_available: true },
    { id: 2, name: 'Avocat Vinaigrette', description: '', price: '5.00', is_available: false },
  ] },
  { id: 11, name: 'Mains', items: [
    { id: 3, name: 'Isombe', description: 'Cassava leaves, peanut', price: '9.50', is_available: true },
    { id: 4, name: 'Tilapia Grillée', description: 'Whole Lake Kivu tilapia', price: '15.00', is_available: true },
  ] },
]
const dishIds = (cats) => cats.flatMap((c) => c.items.map((i) => i.id))

describe('menu search', () => {
  test('without filters every dish is kept in menu order', () => {
    assert.deepEqual(dishIds(filterMenu(menu)), [1, 2, 3, 4])
    assert.equal(countDishes(filterMenu(menu)), 4)
  })

  test('matches names and descriptions, ignoring accents', () => {
    assert.deepEqual(dishIds(filterMenu(menu, { q: 'grillee' })), [4])
    assert.deepEqual(dishIds(filterMenu(menu, { q: 'peanut' })), [3])
  })

  test('a category name keeps the whole category', () => {
    assert.deepEqual(dishIds(filterMenu(menu, { q: 'mains' })), [3, 4])
  })

  test('available only hides sold-out dishes and drops empty categories', () => {
    assert.deepEqual(dishIds(filterMenu(menu, { availableOnly: true })), [1, 3, 4])
    assert.deepEqual(filterMenu(menu, { q: 'avocat', availableOnly: true }), [])
  })

  test('sorts by price within each category', () => {
    assert.deepEqual(dishIds(filterMenu(menu, { sort: 'price-desc' })), [2, 1, 4, 3])
    assert.deepEqual(dishIds(filterMenu(menu, { sort: 'price-asc' })), [1, 2, 3, 4])
  })
})

describe('cart', () => {
  const items = menu.flatMap((c) => c.items)
  const lines = [
    { id: 1, name: 'Sambusa Trio', price: 4.5, quantity: 2 },
    { id: 2, name: 'Avocat Vinaigrette', price: 5, quantity: 1 },
    { id: 3, name: 'Isombe', price: 8, quantity: 1 },
    { id: 99, name: 'Old special', price: 3, quantity: 1 },
  ]

  test('before the menu loads, lines are unchecked and keep their prices', () => {
    const cart = reconcileCart(lines, null)
    assert.equal(cart.checked, false)
    assert.deepEqual(cart.problems, [])
    assert.equal(cart.subtotal, 4.5 * 2 + 5 + 8 + 3)
  })

  test('flags sold-out and removed dishes and prices with the live menu', () => {
    const cart = reconcileCart(lines, items)
    assert.deepEqual(cart.lines.map((l) => l.state), ['ok', 'unavailable', 'ok', 'removed'])
    assert.deepEqual(cart.problems.map((l) => l.id), [2, 99])
    assert.deepEqual(cart.priceChanges.map((l) => l.id), [3])
    assert.equal(cart.subtotal, 4.5 * 2 + 9.5)
    assert.equal(cart.count, 3)
  })

  test('order notes for staff: guest note, pickup and contact', () => {
    assert.equal(orderNotes({ note: ' No chilli ', fulfilment: { type: 'pickup', time: '' }, contactName: 'Aline', phone: '+250 788 000 111' }), 'No chilli · Pickup: ASAP · Contact: Aline, +250 788 000 111')
    assert.equal(orderNotes({ fulfilment: { type: 'pickup', time: '18:30' }, contactName: 'Aline', phone: '0788' }), 'Pickup: 18:30 · Contact: Aline, 0788')
    assert.equal(orderNotes({ fulfilment: { type: 'table', reservationId: 42 }, contactName: 'Aline', phone: '0788' }), 'Dine-in: booking RES-42 · Contact: Aline, 0788')
  })

  test('order notes never exceed what the API accepts', () => {
    const notes = orderNotes({ note: 'x'.repeat(2000), fulfilment: { type: 'pickup', time: '' }, contactName: 'A'.repeat(80), phone: '+250 788 000 111' })
    assert.ok(notes.length <= ORDER_NOTES_LIMIT, String(notes.length))
    assert.match(notes, /Contact: A+, \+250 788 000 111$/)
  })

  test('scheduled pickup must be later today and inside opening hours', () => {
    const now = at('12:00')
    assert.equal(pickupTimeError('', { now }), 'required')
    assert.equal(pickupTimeError('11:00', { now }), 'past')
    assert.equal(pickupTimeError('12:05', { now }), 'past') // less than 15 minutes away
    assert.equal(pickupTimeError('12:30', { now, hours: EVERY_DAY }), '')
    assert.equal(pickupTimeError('22:30', { now, hours: EVERY_DAY }), 'closed')
    assert.equal(pickupTimeError('22:30', { now }), '') // no published hours: the restaurant decides
  })

  test('only upcoming, active bookings at this restaurant can take an order', () => {
    const bookings = [
      { id: 1, restaurant_id: 1, status: 'confirmed', reservation_date: '2026-12-18', start_time: '19:00' },
      { id: 2, restaurant_id: 1, status: 'pending', reservation_date: '2026-12-16', start_time: '20:00' },
      { id: 3, restaurant_id: 1, status: 'cancelled', reservation_date: '2026-12-17', start_time: '19:00' },
      { id: 4, restaurant_id: 2, status: 'confirmed', reservation_date: '2026-12-17', start_time: '19:00' },
      { id: 5, restaurant_id: 1, status: 'confirmed', reservation_date: '2026-12-01', start_time: '19:00' },
    ]
    assert.deepEqual(upcomingBookings(bookings, 1, '2026-12-16').map((b) => b.id), [2, 1])
  })

  test('reorder keeps dishes still on the menu', () => {
    const { lines: again, missing } = reorderable([{ menu_item_id: 1, quantity: 2 }, { menu_item_id: 2, quantity: 1 }, { menu_item_id: 99, quantity: 1 }], items)
    assert.deepEqual(again.map((l) => [l.item.id, l.quantity]), [[1, 2]])
    assert.equal(missing, 2)
  })
})

describe('upcoming bookings anywhere', () => {
  test('a null restaurant lists every restaurant', () => {
    const bookings = [
      { id: 1, restaurant_id: 2, status: 'confirmed', reservation_date: '2026-12-18', start_time: '19:00' },
      { id: 2, restaurant_id: 1, status: 'pending', reservation_date: '2026-12-17', start_time: '12:00' },
      { id: 3, restaurant_id: 1, status: 'completed', reservation_date: '2026-12-17', start_time: '12:00' },
    ]
    assert.deepEqual(upcomingBookings(bookings, null, '2026-12-16').map((b) => b.id), [2, 1])
  })
})

describe('home discovery', () => {
  const dishes = [
    { id: 1, name: 'Goat brochettes', description: 'With grilled plantain', is_available: false, restaurant: restaurants[0] },
    { id: 2, name: 'Grilled tilapia', description: 'Whole fish', is_available: true, restaurant: restaurants[0] },
    { id: 3, name: 'Isombe', description: 'Cassava leaves', is_available: true, restaurant: restaurants[1] },
  ]

  test('dish search needs two letters and matches name or description', () => {
    assert.deepEqual(matchDishes(dishes, 'g'), [])
    assert.deepEqual(matchDishes(dishes, 'cassava').map((d) => d.id), [3])
  })

  test('available dishes come before sold-out ones', () => {
    assert.deepEqual(matchDishes(dishes, 'grill').map((d) => d.id), [2, 1])
  })

  test('recommendations put saved cuisines first, then cuisines ordered before, then popular', () => {
    const picks = recommend(restaurants, { cuisines: ['Swahili'], orderedFrom: [1] })
    assert.deepEqual(picks.map((p) => [p.restaurant.id, p.reason]), [[2, 'taste'], [4, 'history'], [3, 'popular']])
  })

  test('without any history the list is the most popular restaurants', () => {
    assert.deepEqual(recommend(restaurants, {}, 2).map((p) => [p.restaurant.id, p.reason]), [[1, 'popular'], [2, 'popular']])
  })

  test('a guest who ordered everywhere still gets recommendations', () => {
    assert.equal(recommend(restaurants, { orderedFrom: [1, 2, 3, 4] }).length, 4)
  })
})
