/*
 * Restaurant search, filters and sorting for the guest pages. Every filter is backed by a
 * field of GET /public/restaurants/; the state lives in the URL so results can be shared.
 */
import { openState } from './hours.js'

export const SORTS = ['recommended', 'rating', 'price-asc', 'price-desc', 'name']
export const PRICE_LEVELS = [1, 2, 3, 4]
export const MIN_RATINGS = [4.5, 4, 3.5]

/** Lower case without accents, so "cafe" finds "Café". */
export const normalize = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()

/** URLSearchParams → filter state. `sort=price` (older links) means cheapest first. */
export function readFilters(params) {
  const sort = params.get('sort') === 'price' ? 'price-asc' : params.get('sort')
  const rating = Number(params.get('rating'))
  const price = Number(params.get('price'))
  return {
    q: params.get('q') ?? '',
    cuisine: params.get('cuisine') ?? '',
    area: params.get('area') ?? '',
    tags: (params.get('tags') ?? '').split(',').map((t) => t.trim()).filter(Boolean),
    saved: params.get('saved') === '1',
    price: PRICE_LEVELS.includes(price) ? price : 0,
    rating: MIN_RATINGS.includes(rating) ? rating : 0,
    open: params.get('open') === '1',
    bookable: params.get('bookable') === '1',
    online: params.get('online') === '1',
    sort: SORTS.includes(sort) ? sort : 'recommended',
  }
}

/** The filters that narrow the list (search and sort are shown separately). */
export function activeFilters(filters) {
  return ['cuisine', 'area', 'price', 'rating', 'tags', 'open', 'bookable', 'online', 'saved'].filter((key) => (key === 'tags' ? filters.tags.length > 0 : Boolean(filters[key])))
}

export function matchesQuery(restaurant, query) {
  const q = normalize(query)
  if (!q) return true
  const haystack = normalize([restaurant.name, restaurant.cuisine, restaurant.neighborhood, restaurant.address, restaurant.description, ...(restaurant.tags ?? [])].join(' '))
  return q.split(/\s+/).every((word) => haystack.includes(word))
}

export function isOpenNow(restaurant, now) {
  return openState(restaurant.settings?.hours, now).open === true
}

/** `favorites`: the signed-in guest's saved restaurant ids, for the "Saved only" filter. */
export function filterRestaurants(list, filters, now = new Date(), favorites = []) {
  const tags = filters.tags ?? []
  return list.filter(
    (r) =>
      matchesQuery(r, filters.q) &&
      (!filters.cuisine || r.cuisine === filters.cuisine) &&
      (!filters.area || r.neighborhood === filters.area) &&
      tags.every((tag) => (r.tags ?? []).includes(tag)) &&
      (!filters.saved || favorites.includes(r.id)) &&
      (!filters.price || r.price_level <= filters.price) &&
      (!filters.rating || (r.review_count > 0 && r.rating >= filters.rating)) &&
      (!filters.open || isOpenNow(r, now)) &&
      (!filters.bookable || r.accepts_reservations) &&
      (!filters.online || r.accepts_online_orders !== false),
  )
}

/** Rating weighted by how many reviews back it, so one 5-star review does not top the list. */
const score = (r) => (r.rating || 0) * Math.log((r.review_count || 0) + 1)

export function sortRestaurants(list, sort = 'recommended') {
  const byName = (a, b) => a.name.localeCompare(b.name)
  const compare = {
    recommended: (a, b) => score(b) - score(a) || byName(a, b),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || (b.review_count || 0) - (a.review_count || 0) || byName(a, b),
    'price-asc': (a, b) => a.price_level - b.price_level || byName(a, b),
    'price-desc': (a, b) => b.price_level - a.price_level || byName(a, b),
    name: byName,
  }[sort] ?? (() => 0)
  return [...list].sort(compare)
}

/** Distinct values of a text field (or a list field like `tags`) with how many restaurants have each, most common first. */
function counted(list, pick) {
  const counts = new Map()
  for (const r of list) for (const v of [].concat(pick(r) ?? [])) if (v) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

/** Cuisines the listed restaurants actually serve, most common first: [{ value, count }]. */
export const cuisineOptions = (list) => counted(list, (r) => r.cuisine)

/** Neighbourhoods the listed restaurants are in. */
export const areaOptions = (list) => counted(list, (r) => r.neighborhood)

/** Features restaurants describe themselves with (their tags: "outdoor seating", "vegetarian options"…). */
export const tagOptions = (list) => counted(list, (r) => r.tags)

/** Restaurants and cuisines whose name starts with or contains the query, for the search box. */
export function suggestions(list, query, limit = 6) {
  const q = normalize(query)
  if (q.length < 2) return []
  const rank = (text) => {
    const n = normalize(text)
    return n.startsWith(q) ? 0 : n.includes(q) ? 1 : -1
  }
  const restaurants = list.filter((r) => rank(r.name) >= 0).map((r) => ({ type: 'restaurant', value: r.name, id: r.id, rank: rank(r.name) }))
  const cuisines = cuisineOptions(list)
    .filter((c) => rank(c.value) >= 0)
    .map((c) => ({ type: 'cuisine', value: c.value, rank: rank(c.value) }))
  return [...cuisines, ...restaurants].sort((a, b) => a.rank - b.rank).slice(0, limit)
}

/** Restaurants serving the guest's favourite cuisines, best first. */
export function pickedFor(list, cuisines = [], limit = 8) {
  if (!cuisines.length) return []
  return sortRestaurants(
    list.filter((r) => cuisines.includes(r.cuisine)),
    'recommended',
  ).slice(0, limit)
}

/**
 * Dishes whose name or description contains every word of the query, available ones first.
 * `dishes`: [{ id, name, description, price, is_available, restaurant }] from the public menus.
 */
export function matchDishes(dishes, query, limit = 6) {
  const q = normalize(query)
  if (q.length < 2) return []
  const words = q.split(/\s+/)
  return dishes
    .filter((d) => {
      const text = normalize(`${d.name} ${d.description ?? ''}`)
      return words.every((w) => text.includes(w))
    })
    .sort((a, b) => Number(b.is_available) - Number(a.is_available) || normalize(a.name).indexOf(words[0]) - normalize(b.name).indexOf(words[0]) || a.name.localeCompare(b.name))
    .slice(0, limit)
}

/**
 * "Recommended for you": restaurants serving cuisines the guest saved (reason 'taste') or has
 * ordered before (reason 'history'), then the best-rated others (reason 'popular').
 * Restaurants already ordered from are left out, so the list suggests somewhere new.
 * Only data the guest gave or created is used: saved cuisines and past orders.
 */
export function recommend(list, { cuisines = [], orderedFrom = [] } = {}, limit = 8) {
  const pastCuisines = new Set(list.filter((r) => orderedFrom.includes(r.id)).map((r) => r.cuisine).filter(Boolean))
  const fresh = list.filter((r) => !orderedFrom.includes(r.id))
  // A guest who has tried everywhere still gets the list rather than nothing.
  const pool = fresh.length ? fresh : list
  const reasonOf = (r) => (cuisines.includes(r.cuisine) ? 'taste' : pastCuisines.has(r.cuisine) ? 'history' : 'popular')
  const rank = { taste: 0, history: 1, popular: 2 }
  const sorted = sortRestaurants(pool, 'recommended')
  return sorted
    .map((r) => ({ restaurant: r, reason: reasonOf(r) }))
    .sort((a, b) => rank[a.reason] - rank[b.reason])
    .slice(0, limit)
}
