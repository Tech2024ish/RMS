import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Checkbox, EmptyState, Icon, PageHeader, Select } from '../../../components/ui'
import { useData } from '../../../data/store'
import { publicRestaurants } from '../../../data/selectors'
import { RestaurantCard, priceLevel } from '../components/RestaurantCard'
import { ActiveFilters, LoadFailed, RestaurantGridSkeleton } from '../components/GuestUI'
import { activeFilters, areaOptions, cuisineOptions, filterRestaurants, MIN_RATINGS, PRICE_LEVELS, readFilters, sortRestaurants, SORTS, suggestions, tagOptions } from '../lib/discovery'
import { useDebounced } from '../useDebounced'
import { useNow } from '../../../utils/useNow'
import { useT } from '../../../i18n/I18nProvider'
import { cuisineLabel } from '../../shared/cuisines'

const PAGE = 12
// Availability toggles shown next to the search box: URL parameter → icon.
const QUICK = [
  ['open', 'clock'],
  ['bookable', 'calendar'],
  ['online', 'bag'],
]
// Filters inside the Filters menu (the count on its button).
const MENU_FILTERS = ['cuisine', 'area', 'price', 'rating', 'tags', 'saved']

/** A group of options where one is chosen ("Any" first), shown as a short list with counts. */
function OptionList({ name, value, options, anyLabel, total, label = (v) => v, onChange }) {
  return (
    <div className="filter-options">
      {[{ value: '', count: total }, ...options].map((o) => (
        <label key={o.value || 'any'} className="filter-option">
          <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span className="filter-option__label">{o.value ? label(o.value) : anyLabel}</span>
          <span className="filter-option__count">{o.count}</span>
        </label>
      ))}
    </div>
  )
}

export default function Discover() {
  const { db, version, user, session, actions } = useData()
  const { t, k } = useT('customer.discover')
  const [params, setParams] = useSearchParams()
  const [menuOpen, setMenuOpen] = useState(false)
  const filters = readFilters(params)
  const [text, setText] = useState(filters.q)
  const query = useDebounced(text, 250)
  const now = useNow(60_000)
  const listId = useId()
  const menuId = useId()
  const menuButton = useRef(null)
  const isCustomer = session?.experience === 'customer'
  const favorites = useMemo(() => (isCustomer ? (user?.favorites ?? []) : []), [isCustomer, user])

  const update = (patch) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([name, v]) => (v ? next.set(name, String(v)) : next.delete(name)))
    setParams(next, { replace: true })
  }
  const setTags = (tags) => update({ tags: tags.join(',') })

  // Search as you type, once typing pauses; the URL keeps the query so results can be shared.
  useEffect(() => {
    if (query.trim() !== filters.q) update({ q: query.trim() })
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps

  const restaurants = useMemo(() => publicRestaurants(db), [db, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const options = useMemo(() => ({ cuisines: cuisineOptions(restaurants), areas: areaOptions(restaurants), tags: tagOptions(restaurants) }), [restaurants])
  const results = useMemo(() => sortRestaurants(filterRestaurants(restaurants, filters, new Date(now), favorites), filters.sort), [restaurants, params, now, favorites]) // eslint-disable-line react-hooks/exhaustive-deps
  const hints = useMemo(() => suggestions(restaurants, text), [restaurants, text])
  const hasRatings = restaurants.some((r) => r.review_count > 0)
  const hasHours = restaurants.some((r) => r.settings?.hours)
  const [shown, setShown] = useState({ key: '', count: PAGE })
  const filterKey = params.toString()
  const visibleCount = shown.key === filterKey ? shown.count : PAGE

  const clearAll = () => {
    setText('')
    setParams(filters.sort === 'recommended' ? {} : { sort: filters.sort }, { replace: true })
  }
  const clearMenu = () => update({ cuisine: '', area: '', price: '', rating: '', tags: '', saved: '' })
  const closeMenu = () => {
    setMenuOpen(false)
    menuButton.current?.focus()
  }

  const label = {
    cuisine: () => cuisineLabel(filters.cuisine),
    area: () => filters.area,
    price: () => k('upTo', { price: priceLevel(filters.price) }),
    rating: () => k('ratingAtLeast', { rating: filters.rating }),
    open: () => k('openNow'),
    bookable: () => k('takesReservations'),
    online: () => k('ordersOnline'),
    saved: () => k('savedOnly'),
  }
  const active = activeFilters(filters)
  // One chip per chosen feature, so each can be removed on its own.
  const chips = active.flatMap((key) =>
    key === 'tags'
      ? filters.tags.map((tag) => ({ key: `tag-${tag}`, label: tag, onRemove: () => setTags(filters.tags.filter((x) => x !== tag)) }))
      : [{ key, label: label[key](), onRemove: () => update({ [key]: '' }) }],
  )
  const menuCount = active.filter((key) => MENU_FILTERS.includes(key)).length + Math.max(0, filters.tags.length - 1)
  const quick = QUICK.filter(([key]) => key !== 'open' || hasHours)

  let body
  if (!db.restaurantsLoaded) {
    body = db.restaurantsError ? <LoadFailed onRetry={() => actions.loadRestaurants().catch(() => {})} /> : <RestaurantGridSkeleton count={6} />
  } else if (!results.length) {
    body = (
      <EmptyState
        icon="search"
        title={restaurants.length ? k('noMatch') : k('noneYet')}
        body={restaurants.length ? k('noMatchBody') : k('noneYetBody')}
        action={restaurants.length > 0 && <Button variant="secondary" onClick={clearAll}>{k('clearAll')}</Button>}
      />
    )
  } else {
    body = (
      <>
        <div className="r-grid">
          {results.slice(0, visibleCount).map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
        {results.length > visibleCount && (
          <div className="load-more">
            <p className="text-sm text-muted" aria-live="polite">{k('showing', { shown: visibleCount, count: results.length })}</p>
            <Button variant="secondary" onClick={() => setShown({ key: filterKey, count: visibleCount + PAGE })}>
              {k('showMore')}
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <>
      <PageHeader title={k('title')} />

      <div className="discover-bar">
        {/* Keyword search and the Filters menu in one box, like a search field with a dropdown beside it. */}
        <div className="search-box" role="search">
          <label className="search-box__field search-box__field--grow">
            <Icon name="search" size={18} />
            <input
              type="search"
              className="search-box__control"
              aria-label={t('customer.home.searchLabel')}
              placeholder={t('customer.home.searchPlaceholder')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              list={listId}
              autoComplete="off"
              enterKeyHint="search"
            />
          </label>
          <datalist id={listId}>
            {hints.map((h) => (
              <option key={`${h.type}-${h.value}`} value={h.value}>
                {h.type === 'cuisine' ? k('cuisineHint') : k('restaurantHint')}
              </option>
            ))}
          </datalist>
          <button
            ref={menuButton}
            type="button"
            className="search-box__field search-box__field--filter"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((o) => !o)}
          >
            <Icon name="filter" size={18} />
            <span className="search-box__label">{k('filters')}</span>
            {menuCount > 0 && <span className="count-pill">{menuCount}</span>}
            <Icon name={menuOpen ? 'chevronUp' : 'chevronDown'} size={16} />
          </button>
        </div>
        <div className="discover-bar__quick" role="group" aria-label={k('availability')}>
          {quick.map(([key, icon]) => (
            <button key={key} type="button" className="chip" aria-pressed={filters[key]} onClick={() => update({ [key]: filters[key] ? '' : '1' })}>
              <Icon name={icon} size={16} /> {label[key]()}
            </button>
          ))}
        </div>
      </div>

      {menuOpen && (
        <section
          id={menuId}
          className="filter-menu"
          aria-label={k('filters')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') closeMenu()
          }}
        >
          <div className="filter-menu__groups">
            {options.cuisines.length > 1 && (
              <fieldset className="filter-menu__group">
                <legend className="field__label">{k('cuisine')}</legend>
                <OptionList name="cuisine" value={filters.cuisine} options={options.cuisines} total={restaurants.length} anyLabel={t('ui.all')} label={cuisineLabel} onChange={(v) => update({ cuisine: v })} />
              </fieldset>
            )}
            {options.areas.length > 1 && (
              <fieldset className="filter-menu__group">
                <legend className="field__label">{k('area')}</legend>
                <OptionList name="area" value={filters.area} options={options.areas} total={restaurants.length} anyLabel={k('anyArea')} onChange={(v) => update({ area: v })} />
              </fieldset>
            )}
            <div className="filter-menu__group">
              <fieldset>
                <legend className="field__label">{k('price')}</legend>
                <div className="chips chips--wrap">
                  {[0, ...PRICE_LEVELS].map((p) => (
                    <button key={p} type="button" className="chip" aria-pressed={filters.price === p} onClick={() => update({ price: p })}>
                      {p ? k('upTo', { price: priceLevel(p) }) : k('anyPrice')}
                    </button>
                  ))}
                </div>
              </fieldset>
              {hasRatings && (
                <fieldset className="filter-menu__sub">
                  <legend className="field__label">{k('rating')}</legend>
                  <div className="chips chips--wrap">
                    {[0, ...MIN_RATINGS].map((r) => (
                      <button key={r} type="button" className="chip" aria-pressed={filters.rating === r} onClick={() => update({ rating: r })}>
                        {r ? k('ratingAtLeast', { rating: r }) : k('anyRating')}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
            </div>
            {(options.tags.length > 0 || isCustomer) && (
              <fieldset className="filter-menu__group">
                <legend className="field__label">{k('features')}</legend>
                <div className="filter-options">
                  {isCustomer && <Checkbox label={k('savedOnly')} checked={filters.saved} onChange={(e) => update({ saved: e.target.checked ? '1' : '' })} />}
                  {options.tags.map((tag) => (
                    <Checkbox
                      key={tag.value}
                      label={`${tag.value} (${tag.count})`}
                      checked={filters.tags.includes(tag.value)}
                      onChange={(e) => setTags(e.target.checked ? [...filters.tags, tag.value] : filters.tags.filter((x) => x !== tag.value))}
                    />
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          <div className="filter-menu__footer">
            <Button variant="ghost" onClick={clearMenu} disabled={!menuCount}>
              {k('reset')}
            </Button>
            <Button onClick={closeMenu}>{k('showResults', { count: results.length })}</Button>
          </div>
        </section>
      )}

      <div className="discover-results__bar">
        <p className="discover-results__count" role="status">
          {db.restaurantsLoaded ? k('count', { count: results.length }) : t('ui.loading')}
        </p>
        <label className="discover-results__sort">
          <span className="text-sm text-muted">{k('sortBy')}</span>
          <Select value={filters.sort} onChange={(e) => update({ sort: e.target.value === 'recommended' ? '' : e.target.value })}>
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {k(`sort.${s}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <ActiveFilters items={chips} onClearAll={clearAll} />
      <div className="discover-results__body" aria-busy={!db.restaurantsLoaded}>
        {body}
      </div>
    </>
  )
}
