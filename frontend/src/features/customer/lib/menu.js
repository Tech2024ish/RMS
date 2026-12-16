/* Searching and sorting one restaurant's public menu (GET /restaurants/:id/menu/). */
import { normalize } from './discovery.js'

export const MENU_SORTS = ['menu', 'price-asc', 'price-desc']

/**
 * categories: [{ ...category, items }] → the same shape with only the matching dishes,
 * dropping categories left empty. A query that names a category keeps all its dishes.
 */
export function filterMenu(categories, { q = '', availableOnly = false, sort = 'menu' } = {}) {
  const query = normalize(q)
  const words = query ? query.split(/\s+/) : []
  const matches = (text) => words.every((w) => normalize(text).includes(w))
  const order = {
    menu: null,
    'price-asc': (a, b) => Number(a.price) - Number(b.price),
    'price-desc': (a, b) => Number(b.price) - Number(a.price),
  }[sort]
  return categories
    .map((c) => {
      const categoryHit = words.length > 0 && matches(c.name)
      let items = c.items.filter((i) => (!availableOnly || i.is_available) && (!words.length || categoryHit || matches(`${i.name} ${i.description ?? ''}`)))
      if (order) items = [...items].sort(order)
      return { ...c, items }
    })
    .filter((c) => c.items.length)
}

export const countDishes = (categories) => categories.reduce((n, c) => n + c.items.length, 0)
