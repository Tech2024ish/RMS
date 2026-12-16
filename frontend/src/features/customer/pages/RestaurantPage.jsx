import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, Checkbox, ConfirmDialog, DetailList, EmptyState, Icon, Input, Modal, Select, Skeleton, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { menuCategories, menuItems, publicRestaurants } from '../../../data/selectors'
import { formatMoney, useCurrency } from '../../../utils/format'
import { FavoriteButton, Media, priceLevel, Rating } from '../components/RestaurantCard'
import { Reviews } from '../components/Reviews'
import { DishGridSkeleton, HoursList, LoadFailed, OpenStatus } from '../components/GuestUI'
import { countDishes, filterMenu, MENU_SORTS } from '../lib/menu'
import { useI18n, useT } from '../../../i18n/I18nProvider'
import { cuisineLabel } from '../../shared/cuisines'
import { DishCard } from '../components/DishCard'

const MAX_QTY = 20

function DishModal({ dish, restaurant, orderable, onClose }) {
  const cart = useCart()
  const toast = useToast()
  const { k } = useT('customer.restaurant')
  const [qty, setQty] = useState(1)
  const [conflict, setConflict] = useState(false)
  if (!dish) return null
  const canAdd = orderable && dish.is_available
  const add = (force = false) => {
    if (!force && cart.restaurantId && cart.restaurantId !== restaurant.id && cart.count > 0) return setConflict(true)
    cart.add(restaurant.id, dish, qty)
    toast.success(k('added', { qty, name: dish.name }), `${formatMoney(Number(dish.price) * qty)}`)
    onClose()
  }
  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={dish.name}
        footer={
          canAdd ? (
            <div className="row" style={{ width: '100%' }}>
              <div className="qty" role="group" aria-label={k('quantity')}>
                <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label={k('decrease')}>
                  <Icon name="minus" size={14} />
                </button>
                <span aria-live="polite">{qty}</span>
                <button type="button" onClick={() => setQty((q) => Math.min(MAX_QTY, q + 1))} disabled={qty >= MAX_QTY} aria-label={k('increase')}>
                  <Icon name="plus" size={14} />
                </button>
              </div>
              <Button className="spacer" onClick={() => add()} data-autofocus>
                {k('addToOrder', { amount: formatMoney(Number(dish.price) * qty) })}
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={onClose} data-autofocus>
              {k('close')}
            </Button>
          )
        }
      >
        {dish.image && <img className="dish-modal__photo" src={dish.image} alt={dish.name} />}
        <p className="text-muted">{dish.description || k('freshly')}</p>
        <p className="price" style={{ marginTop: 12, fontSize: 'var(--text-lg)' }}>{formatMoney(dish.price)}</p>
        {!dish.is_available && (
          <div style={{ marginTop: 12 }}>
            <Alert tone="warning">{k('soldOutBody')}</Alert>
          </div>
        )}
        {dish.is_available && !orderable && (
          <div style={{ marginTop: 12 }}>
            <Alert tone="info">{k('noOnline')}</Alert>
          </div>
        )}
      </Modal>
      <ConfirmDialog
        open={conflict}
        tone="warning"
        onClose={() => setConflict(false)}
        onConfirm={() => {
          cart.clear()
          add(true)
        }}
        title={k('newOrderTitle')}
        body={k('newOrderBody')}
        confirmLabel={k('newOrderConfirm')}
      />
    </>
  )
}

function PageSkeleton() {
  const { t } = useI18n()
  return (
    <div role="status" aria-label={t('ui.loading')}>
      <Skeleton height={0} style={{ aspectRatio: '21 / 8', minHeight: 200, borderRadius: 'var(--radius-xl)' }} />
      <Skeleton width="40%" height={20} style={{ marginTop: 24 }} />
      <Skeleton width="70%" height={14} style={{ marginTop: 12, marginBottom: 32 }} />
      <DishGridSkeleton count={6} />
    </div>
  )
}

export default function RestaurantPage() {
  const { restaurantId } = useParams()
  const { hash, pathname, state } = useLocation()
  const navigate = useNavigate()
  const { db, version, actions } = useData()
  const { t, k } = useT('customer.restaurant')
  const cart = useCart()
  const rid = Number(restaurantId)
  const { loadMenu } = actions
  const retryMenu = () => loadMenu?.(rid).catch(() => {})
  useEffect(() => {
    loadMenu?.(rid).catch(() => {})
  }, [loadMenu, rid])
  const [dish, setDish] = useState(null)
  const [search, setSearch] = useState('')
  const [availableOnly, setAvailableOnly] = useState(false)
  const [sort, setSort] = useState('menu')

  const data = useMemo(() => {
    const restaurant = publicRestaurants(db).find((r) => r.id === rid)
    if (!restaurant) return null
    const items = menuItems(db, rid)
    const categories = menuCategories(db, rid)
      .filter((c) => c.is_active)
      .map((c) => ({ ...c, items: items.filter((i) => i.category === c.id) }))
      .filter((c) => c.items.length)
    return { restaurant, categories }
  }, [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps

  useCurrency(data?.restaurant.currency)

  const shownCategories = useMemo(() => (data ? filterMenu(data.categories, { q: search, availableOnly, sort }) : []), [data, search, availableOnly, sort])
  const menuLoaded = Boolean(db.menusLoaded?.[rid])
  const filtering = Boolean(search.trim()) || availableOnly

  useEffect(() => {
    if (!hash || !menuLoaded) return
    document.querySelector(hash)?.scrollIntoView({ block: 'center' })
  }, [hash, menuLoaded])

  // "Add to Cart" on the Favourites and Home pages lands here with the dish to open, once the menu is in.
  const wanted = state?.openDish && data?.categories.flatMap((c) => c.items).find((i) => i.id === state.openDish)
  const shownDish = dish ?? (wanted?.is_available ? wanted : null)
  const closeDish = () => {
    setDish(null)
    if (state?.openDish) navigate(`${pathname}${hash}`, { replace: true, state: null })
  }

  if (!data) {
    if (!db.restaurantsLoaded) return db.restaurantsError ? <LoadFailed onRetry={() => actions.loadRestaurants().catch(() => {})} /> : <PageSkeleton />
    return <EmptyState icon="store" title={t('admin.restaurants.notFound')} body={k('notFoundBody')} action={<ButtonLink to="/eat/discover" variant="secondary">{t('customer.discover.title')}</ButtonLink>} />
  }
  const { restaurant, categories } = data
  const orderable = restaurant.accepts_online_orders !== false
  const hours = restaurant.settings?.hours
  const inCart = (id) => (cart.restaurantId === rid ? cart.lines.find((l) => l.id === id)?.quantity : 0)
  const cartHere = cart.restaurantId === rid && cart.count > 0

  let menu
  if (!menuLoaded) {
    menu = db.menuErrors?.[rid] ? <LoadFailed title={k('menuFailed')} onRetry={retryMenu} /> : <DishGridSkeleton count={6} />
  } else if (categories.length === 0) {
    menu = <EmptyState icon="book" title={k('menuSoon')} body={k('menuSoonBody')} />
  } else if (shownCategories.length === 0) {
    menu = (
      <EmptyState
        icon="search"
        title={k('noDishMatch')}
        body={k('noDishMatchBody')}
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setSearch('')
              setAvailableOnly(false)
            }}
          >
            {t('customer.discover.clearAll')}
          </Button>
        }
      />
    )
  } else {
    menu = shownCategories.map((c) => (
      <section key={c.id} id={`cat-${c.id}`} className="menu-section" aria-labelledby={`cat-title-${c.id}`}>
        <h2 id={`cat-title-${c.id}`} className="menu-section__title">{c.name}</h2>
        {c.description && <p className="text-sm text-muted">{c.description}</p>}
        <div className="dish-list">
          {c.items.map((i) => (
            <DishCard key={i.id} dish={i} count={inCart(i.id)} orderable={orderable} onOpen={() => setDish(i)} />
          ))}
        </div>
      </section>
    ))
  }

  return (
    <>
      <div className="r-cover">
        <Media src={restaurant.image} alt={restaurant.name} />
        <FavoriteButton restaurant={restaurant} />
        <div className="r-cover__body">
          <p style={{ opacity: 0.85 }}>{[cuisineLabel(restaurant.cuisine), priceLevel(restaurant.price_level), restaurant.neighborhood].filter(Boolean).join(' · ')}</p>
          <h1 className="r-cover__title">{restaurant.name}</h1>
        </div>
      </div>

      <div className="r-layout">
        <div>
          <div className="row row--wrap" style={{ '--gap': '8px 16px' }}>
            <Rating value={restaurant.rating} count={restaurant.review_count} />
            <OpenStatus hours={hours} />
            {restaurant.address && (
              <span className="text-sm text-muted row" style={{ '--gap': '6px' }}>
                <Icon name="pin" size={16} /> {restaurant.address}
              </span>
            )}
          </div>
          {restaurant.description && <p style={{ marginTop: 12 }} className="text-muted">{restaurant.description}</p>}

          <div className="r-quick">
            {restaurant.accepts_reservations && (
              <ButtonLink to={`/eat/r/${restaurant.id}/book`} icon="calendar">
                {k('findTable')}
              </ButtonLink>
            )}
            {restaurant.phone && (
              <a className="btn btn--secondary" href={`tel:${restaurant.phone}`}>
                <Icon name="phone" size={16} /> {k('call')}
              </a>
            )}
            <a className="btn btn--ghost" href="#about">
              {k('about')}
            </a>
          </div>

          {!orderable && (
            <div style={{ marginTop: 16 }}>
              <Alert tone="info">{k('noOnline')}</Alert>
            </div>
          )}

          <div className="menu-tools" role="search" aria-label={k('searchMenu')}>
            <Input icon="search" type="search" aria-label={k('searchMenu')} placeholder={k('searchMenuPlaceholder')} value={search} onChange={(e) => setSearch(e.target.value)} enterKeyHint="search" />
            <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t('customer.discover.sortBy')}>
              {MENU_SORTS.map((s) => (
                <option key={s} value={s}>
                  {k(`sort.${s}`)}
                </option>
              ))}
            </Select>
            <Checkbox label={k('availableOnly')} checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} />
          </div>
          {filtering && menuLoaded && (
            <p className="text-sm text-muted" role="status" style={{ marginTop: 8 }}>
              {k('dishCount', { count: countDishes(shownCategories) })}
            </p>
          )}

          {shownCategories.length > 1 && (
            <nav className="menu-nav chips" aria-label={k('sections')}>
              {shownCategories.map((c) => (
                <a key={c.id} href={`#cat-${c.id}`} className="chip">
                  {c.name}
                </a>
              ))}
              <a href="#reviews" className="chip">
                {t('customer.reviews.title')}
              </a>
            </nav>
          )}

          {menu}
          <section id="reviews" className="menu-section">
            <Reviews restaurant={restaurant} />
          </section>
        </div>

        <aside className="r-layout__aside stack">
          <Card title={k('book')}>
            {restaurant.accepts_reservations ? (
              <div className="stack">
                <p className="text-sm text-muted">{k('bookBody')}</p>
                <ButtonLink to={`/eat/r/${restaurant.id}/book`} block icon="calendar">
                  {k('findTable')}
                </ButtonLink>
              </div>
            ) : (
              <Alert tone="info">{k('walkIns')}</Alert>
            )}
          </Card>
          <Card title={k('about')} id="about">
            <DetailList
              items={[
                restaurant.address && [k('address'), restaurant.address],
                restaurant.phone && [t('auth.fields.phone'), <a key="p" href={`tel:${restaurant.phone}`}>{restaurant.phone}</a>],
                [t('customer.discover.price'), priceLevel(restaurant.price_level)],
                [k('ordering'), orderable ? k('orderingOn') : k('orderingOff')],
              ].filter(Boolean)}
            />
            <h3 className="field__label" style={{ marginTop: 16, marginBottom: 8 }}>{k('hours')}</h3>
            {hours ? <HoursList hours={hours} /> : <p className="text-sm text-muted">{k('notPublished')}</p>}
            {restaurant.tags.length > 0 && (
              <div className="chips" style={{ marginTop: 16, flexWrap: 'wrap' }}>
                {restaurant.tags.map((tag) => (
                  <span key={tag} className="badge">{tag}</span>
                ))}
              </div>
            )}
          </Card>
        </aside>
      </div>

      {cartHere && (
        <div className="sticky-cta">
          <Link to="/eat/cart" className="btn btn--primary btn--lg">
            <span className="row" style={{ '--gap': '10px' }}>
              <span className="in-cart" style={{ background: 'rgb(255 255 255 / 0.2)', color: '#fff' }}>{cart.count}</span>
              {k('viewOrder')}
            </span>
            <span className="tabular">{formatMoney(cart.subtotal)}</span>
          </Link>
        </div>
      )}

      {shownDish && <DishModal key={shownDish.id} dish={shownDish} restaurant={restaurant} orderable={orderable} onClose={closeDish} />}
    </>
  )
}
