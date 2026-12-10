import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Checkbox, EmptyState, Icon, Modal, PageHeader, SearchInput, Select } from '../../../components/ui'
import { useData } from '../../../data/store'
import { publicRestaurants } from '../../../data/selectors'
import { RestaurantCard } from '../components/RestaurantCard'
import { CUISINE_CHIPS } from './Home'
import { useT } from '../../../i18n/I18nProvider'
import { cuisineLabel } from '../../shared/cuisines'

export default function Discover() {
  const { db, version } = useData()
  const { t, k } = useT('customer.discover')
  const [params, setParams] = useSearchParams()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const query = params.get('q') ?? ''
  const cuisine = params.get('cuisine') ?? ''
  const price = params.get('price') ?? ''
  const bookable = params.get('bookable') === '1'
  const sort = params.get('sort') ?? 'recommended'

  const update = (patch) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([name, v]) => (v ? next.set(name, v) : next.delete(name)))
    setParams(next, { replace: true })
  }

  const restaurants = useMemo(() => publicRestaurants(db), [db, version]) // eslint-disable-line react-hooks/exhaustive-deps
  const results = restaurants
    .filter(
      (r) =>
        (!query || `${r.name} ${r.cuisine} ${r.neighborhood} ${r.tags.join(' ')} ${r.description}`.toLowerCase().includes(query.toLowerCase())) &&
        (!cuisine || r.cuisine === cuisine) &&
        (!price || r.price_level <= Number(price)) &&
        (!bookable || r.accepts_reservations),
    )
    .sort((a, b) => (sort === 'rating' ? b.rating - a.rating : sort === 'price' ? a.price_level - b.price_level : b.rating * Math.log(b.review_count + 1) - a.rating * Math.log(a.review_count + 1)))
  const activeFilters = [cuisine, price, bookable].filter(Boolean).length

  const filters = (
    <div className="stack">
      <div className="field">
        <span className="field__label">{k('price')}</span>
        <Select value={price} onChange={(e) => update({ price: e.target.value })} aria-label={k('maxPrice')}>
          <option value="">{k('anyPrice')}</option>
          <option value="1">$ · {t('business.profile.price.1')}</option>
          <option value="2">{k('upTo', { price: '$$' })}</option>
          <option value="3">{k('upTo', { price: '$$$' })}</option>
        </Select>
      </div>
      <Checkbox label={k('takesReservations')} checked={bookable} onChange={(e) => update({ bookable: e.target.checked ? '1' : '' })} />
    </div>
  )

  return (
    <>
      <PageHeader title={k('title')} description={k('count', { count: results.length })} />
      <div className="row row--wrap" style={{ marginBottom: 16 }}>
        <div style={{ flex: '1 1 260px', maxWidth: 480 }}>
          <SearchInput label={t('admin.restaurants.search')} value={query} onChange={(e) => update({ q: e.target.value })} />
        </div>
        <Select value={sort} onChange={(e) => update({ sort: e.target.value === 'recommended' ? '' : e.target.value })} aria-label={k('sortBy')} style={{ width: 180 }}>
          <option value="recommended">{k('sort.recommended')}</option>
          <option value="rating">{k('sort.rating')}</option>
          <option value="price">{k('sort.price')}</option>
        </Select>
        <Button variant="secondary" icon="filter" onClick={() => setFiltersOpen(true)}>
          {k('filters')}{activeFilters ? ` (${activeFilters})` : ''}
        </Button>
      </div>
      <div className="chips" style={{ marginBottom: 24 }} role="group" aria-label={t('business.profile.f.cuisine')}>
        <button type="button" className="chip" aria-pressed={!cuisine} onClick={() => update({ cuisine: '' })}>
          {t('ui.all')}
        </button>
        {CUISINE_CHIPS.map(([c, icon]) => (
          <button key={c} type="button" className="chip" aria-pressed={cuisine === c} onClick={() => update({ cuisine: cuisine === c ? '' : c })}>
            <Icon name={icon} size={16} /> {cuisineLabel(c)}
          </button>
        ))}
      </div>
      {results.length ? (
        <div className="r-grid">
          {results.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      ) : (
        <EmptyState
          icon="search"
          title={t('admin.restaurants.noMatch')}
          body={k('noMatchBody')}
          action={<Button variant="secondary" onClick={() => setParams({})}>{k('clearAll')}</Button>}
        />
      )}
      <Modal
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title={k('filters')}
        footer={
          <>
            <Button variant="ghost" onClick={() => update({ price: '', bookable: '' })}>
              {k('reset')}
            </Button>
            <Button onClick={() => setFiltersOpen(false)}>{k('showResults', { count: results.length })}</Button>
          </>
        }
      >
        {filters}
      </Modal>
    </>
  )
}
