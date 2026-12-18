/*
 * Home page discovery: one search box for restaurants, dishes and cuisines, compact filters
 * and live results, right under the greeting. Search and filters live in the URL (same
 * names as the Discover page), so "See all" opens Discover with the same results.
 */
import { useEffect, useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, ButtonLink, EmptyState, Icon, Modal } from '../../../components/ui'
import { useData } from '../../../data/store'
import { categoryRestaurant, publicRestaurants } from '../../../data/selectors'
import { formatMoney } from '../../../utils/format'
import { useNow } from '../../../utils/useNow'
import { useT } from '../../../i18n/I18nProvider'
import { cuisineLabel } from '../../shared/cuisines'
import { activeFilters, cuisineOptions, filterRestaurants, matchDishes, MIN_RATINGS, PRICE_LEVELS, readFilters, sortRestaurants, suggestions } from '../lib/discovery'
import { useDebounced } from '../useDebounced'
import { ActiveFilters, FilterDropdown, LoadFailed, RestaurantGridSkeleton } from './GuestUI'
import { Media, priceLevel, RestaurantCard } from './RestaurantCard'

const SHOWN = 6
// Service toggles: URL parameter → icon. Delivery is not offered by the platform, so it has none.
const TOGGLES = [
  ['open', 'clock'],
  ['online', 'bag'],
  ['bookable', 'calendar'],
]
const FILTER_KEYS = ['cuisine', 'price', 'rating', 'open', 'online', 'bookable']

export function DiscoverySection() {
  const { db, version, actions } = useData()
  const { t, k } = useT('customer.homeSearch')
  const [params, setParams] = useSearchParams()
  const filters = readFilters(params)
  const [text, setText] = useState(filters.q)
  const query = useDebounced(text, 250)
  const [sheetOpen, setSheetOpen] = useState(false)
  const now = useNow(60_000)
  const listId = useId()

  const update = (patch) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([name, v]) => (v ? next.set(name, String(v)) : next.delete(name)))
    setParams(next, { replace: true })
  }

  useEffect(() => {
    if (query.trim() !== filters.q) update({ q: query.trim() })
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps

  // Dish search reads the public menus once, when the guest first types something.
  const { loadMenusForSearch } = actions
  const wantsDishes = query.trim().length >= 2
  useEffect(() => {
    if (wantsDishes && db.restaurantsLoaded) loadMenusForSearch?.().catch(() => {})
  }, [wantsDishes, db.restaurantsLoaded, loadMenusForSearch])

  const restaurants = useMemo(() => publicRestaurants(db), [db, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const cuisines = useMemo(() => cuisineOptions(restaurants), [restaurants])
  const results = useMemo(() => sortRestaurants(filterRestaurants(restaurants, filters, new Date(now)), filters.sort), [restaurants, params, now]) // eslint-disable-line react-hooks/exhaustive-deps

  // Every dish from the menus read so far (plus the featured ones), each with its restaurant.
  const dishes = useMemo(() => {
    const byId = new Map(restaurants.map((r) => [r.id, r]))
    const all = new Map()
    for (const d of db.featuredDishes ?? []) if (byId.has(d.restaurant_id)) all.set(d.id, { ...d, restaurant: byId.get(d.restaurant_id) })
    for (const item of db.items) {
      const restaurant = byId.get(categoryRestaurant(db, item.category))
      if (restaurant) all.set(item.id, { ...item, restaurant })
    }
    return [...all.values()]
  }, [db, version, restaurants]) // eslint-disable-line react-hooks/exhaustive-deps
  // Dishes only from restaurants that pass the filters, so the two result lists agree.
  const allowed = new Set(results.map((r) => r.id))
  const dishHits = matchDishes(
    dishes.filter((d) => allowed.has(d.restaurant.id)),
    filters.q,
  )
  const hints = useMemo(() => {
    const names = suggestions(restaurants, text).map((h) => ({ ...h, hint: h.type === 'cuisine' ? k('cuisine') : k('restaurant') }))
    const dishNames = matchDishes(dishes, text, 4).map((d) => ({ type: 'dish', value: d.name, hint: d.restaurant.name }))
    return [...names, ...dishNames].slice(0, 8)
  }, [restaurants, dishes, text, k])

  const active = activeFilters(filters).filter((key) => FILTER_KEYS.includes(key))
  const searching = Boolean(filters.q) || active.length > 0
  const label = {
    cuisine: () => cuisineLabel(filters.cuisine),
    price: () => t('customer.discover.upTo', { price: priceLevel(filters.price) }),
    rating: () => t('customer.discover.ratingAtLeast', { rating: filters.rating }),
    open: () => k('openNow'),
    online: () => k('pickup'),
    bookable: () => k('dineIn'),
  }
  const chips = active.map((key) => ({ key, label: label[key](), onRemove: () => update({ [key]: '' }) }))
  const clearAll = () => {
    setText('')
    update({ q: '', ...Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])) })
  }
  const discoverLink = `/eat/discover${params.toString() ? `?${params}` : ''}`
  const hasRatings = restaurants.some((r) => r.review_count > 0)
  const hasHours = restaurants.some((r) => r.settings?.hours)
  const toggles = TOGGLES.filter(([key]) => key !== 'open' || hasHours)

  const options = {
    cuisine: [{ value: '', label: t('ui.all') }, ...cuisines.map((c) => ({ value: c.value, label: cuisineLabel(c.value), count: c.count }))],
    price: [{ value: '', label: t('customer.discover.anyPrice') }, ...PRICE_LEVELS.map((p) => ({ value: p, label: t('customer.discover.upTo', { price: priceLevel(p) }) }))],
    rating: [{ value: '', label: t('customer.discover.anyRating') }, ...MIN_RATINGS.map((r) => ({ value: r, label: t('customer.discover.ratingAtLeast', { rating: r }) }))],
  }
  const dropdowns = [
    cuisines.length > 1 && ['cuisine', k('cuisineFilter')],
    ['price', k('price')],
    hasRatings && ['rating', k('rating')],
  ].filter(Boolean)

  const toggleButtons = toggles.map(([key, icon]) => (
    <button key={key} type="button" className="chip" aria-pressed={filters[key]} onClick={() => update({ [key]: filters[key] ? '' : '1' })}>
      <Icon name={icon} size={16} /> {label[key]()}
    </button>
  ))

  let resultsView = null
  if (searching) {
    if (!db.restaurantsLoaded) {
      resultsView = db.restaurantsError ? <LoadFailed onRetry={() => actions.loadRestaurants().catch(() => {})} /> : <RestaurantGridSkeleton count={3} />
    } else if (!results.length && !dishHits.length) {
      resultsView = (
        <EmptyState
          icon="search"
          title={k('noMatch')}
          body={k('noMatchBody')}
          action={
            <Button variant="secondary" onClick={clearAll}>
              {k('clearAll')}
            </Button>
          }
        />
      )
    } else {
      resultsView = (
        <div className="stack" style={{ '--gap': 'var(--space-6)' }}>
          {filters.q.length >= 2 && (
            <div>
              <h3 className="discovery__group-title">{k('dishes')}</h3>
              {dishHits.length ? (
                <ul className="dish-hits">
                  {dishHits.map((d) => (
                    <li key={d.id}>
                      <Link to={`/eat/r/${d.restaurant.id}#dish-${d.id}`} state={{ openDish: d.id }} className="dish-hit">
                        <span className="thumb">
                          <Media src={d.image} />
                        </span>
                        <span className="dish-hit__text">
                          <span className="strong truncate">{d.name}</span>
                          <span className="text-sm text-muted truncate">{d.restaurant.name}</span>
                        </span>
                        <span className="dish-hit__end">
                          <span className="price text-sm">{formatMoney(d.price, { currency: d.restaurant.currency })}</span>
                          {!d.is_available && <span className="text-xs text-subtle">{k('soldOut')}</span>}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">{db.dishSearch?.loading ? k('searchingMenus') : k('noDishes')}</p>
              )}
              {db.dishSearch?.partial && <p className="text-xs text-subtle" style={{ marginTop: 8 }}>{k('partial')}</p>}
            </div>
          )}
          {results.length > 0 && (
            <div>
              <h3 className="discovery__group-title">{k('restaurants')}</h3>
              <div className="r-grid">
                {results.slice(0, SHOWN).map((r) => (
                  <RestaurantCard key={r.id} restaurant={r} />
                ))}
              </div>
              {results.length > SHOWN && (
                <div className="load-more">
                  <ButtonLink to={discoverLink} variant="secondary" trailingIcon="arrowRight">
                    {k('seeAll', { count: results.length })}
                  </ButtonLink>
                </div>
              )}
            </div>
          )}
        </div>
      )
    }
  }

  return (
    <section className="discovery" aria-labelledby="discovery-title">
      <h2 id="discovery-title" className="sr-only">
        {k('title')}
      </h2>
      <div className="discovery__search" role="search">
        <Icon name="search" size={20} />
        <input
          type="search"
          className="discovery__input"
          aria-label={k('label')}
          placeholder={k('placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          list={listId}
          autoComplete="off"
          enterKeyHint="search"
        />
        <datalist id={listId}>
          {hints.map((h) => (
            <option key={`${h.type}-${h.value}`} value={h.value}>
              {h.hint}
            </option>
          ))}
        </datalist>
        {text && (
          <button type="button" className="discovery__clear" onClick={() => setText('')} aria-label={k('clearSearch')}>
            <Icon name="x" size={16} />
          </button>
        )}
      </div>

      <div className="discovery__filters">
        {/* Wide screens: every filter inline. Phones: the toggles plus one button that opens a bottom sheet. */}
        <div className="discovery__inline" role="group" aria-label={k('filters')}>
          {dropdowns.map(([key, name]) => (
            <FilterDropdown key={key} label={name} value={filters[key] || ''} options={options[key]} onChange={(v) => update({ [key]: v })} />
          ))}
          {toggleButtons}
        </div>
        <div className="discovery__compact">
          <button type="button" className="chip" onClick={() => setSheetOpen(true)} aria-haspopup="dialog">
            <Icon name="filter" size={16} /> {k('filters')}
            {active.length > 0 && <span className="count-pill">{active.length}</span>}
          </button>
          {toggleButtons}
        </div>
      </div>

      {searching && (
        <div className="discovery__status">
          <p className="strong" role="status">
            {db.restaurantsLoaded ? k('matching', { count: results.length }) : t('ui.loading')}
          </p>
          <ActiveFilters items={chips} onClearAll={clearAll} />
          {chips.length <= 1 && (
            <button type="button" className="active-filters__clear" onClick={clearAll}>
              {k('clearAll')}
            </button>
          )}
        </div>
      )}
      {resultsView && <div className="discovery__results">{resultsView}</div>}

      <Modal
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={k('filters')}
        footer={
          <>
            <Button variant="ghost" onClick={() => update(Object.fromEntries(FILTER_KEYS.map((key) => [key, ''])))} disabled={!active.length}>
              {k('clearAll')}
            </Button>
            <Button onClick={() => setSheetOpen(false)}>{k('show', { count: results.length })}</Button>
          </>
        }
      >
        <div className="stack" style={{ '--gap': 'var(--space-5)' }}>
          {dropdowns.map(([key, name]) => (
            <fieldset key={key} className="filter-menu__group">
              <legend className="field__label" style={{ marginBottom: 8 }}>
                {name}
              </legend>
              <div className="chips chips--wrap">
                {options[key].map((o) => (
                  <button key={o.value || 'any'} type="button" className="chip" aria-pressed={(filters[key] || '') === o.value} onClick={() => update({ [key]: o.value })}>
                    {o.label}
                  </button>
                ))}
              </div>
            </fieldset>
          ))}
          <fieldset className="filter-menu__group">
            <legend className="field__label" style={{ marginBottom: 8 }}>
              {k('availability')}
            </legend>
            <div className="chips chips--wrap">{toggleButtons}</div>
          </fieldset>
        </div>
      </Modal>
    </section>
  )
}
