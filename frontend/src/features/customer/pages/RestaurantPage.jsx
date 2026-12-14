import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DetailList, EmptyState, Icon, Modal, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { menuCategories, menuItems, publicRestaurants } from '../../../data/selectors'
import { formatMoney, useCurrency } from '../../../utils/format'
import { FavoriteButton, Media, priceLevel, Rating } from '../components/RestaurantCard'
import { Reviews } from '../components/Reviews'
import { useT } from '../../../i18n/I18nProvider'
import { cuisineLabel } from '../../shared/cuisines'
import { cx } from '../../../utils/cx'

/** Saves the dish to the guest's favourites; guests who are not signed in are sent to sign in. */
function DishFavoriteButton({ dish }) {
  const { user, session, actions } = useData()
  const { k } = useT('customer.restaurant')
  const toast = useToast()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const active = Boolean(user?.favoriteDishes?.includes(dish.id))
  return (
    <button
      type="button"
      className={cx('dish-tile__fav', active && 'is-active')}
      aria-pressed={active}
      aria-label={active ? k('unsaveDish', { name: dish.name }) : k('saveDish', { name: dish.name })}
      onClick={() => {
        if (session?.experience !== 'customer') return navigate('/sign-in', { state: { from: `${pathname}#dish-${dish.id}` } })
        attempt(() => actions.toggleFavoriteDish(dish.id), { toast, success: active ? k('dishUnsaved') : k('dishSaved') })
      }}
    >
      <Icon name="heart" size={18} />
    </button>
  )
}

/** A dish on the guest menu: photo, stock badge, heart, name, description, price and add button. */
function DishCard({ dish, count, onOpen }) {
  const { k } = useT('customer.restaurant')
  const available = dish.is_available
  return (
    <article id={`dish-${dish.id}`} className={cx('dish-tile', !available && 'is-sold-out')}>
      <div className="dish-tile__media">
        <button type="button" className="dish-tile__photo" onClick={onOpen} disabled={!available} tabIndex={-1} aria-hidden>
          {dish.image ? <img src={dish.image} alt="" loading="lazy" /> : <Icon name="utensils" size={36} />}
        </button>
        <span className={cx('dish-tile__stock', available ? 'is-in' : 'is-out')}>{available ? k('inStock') : k('outOfStock')}</span>
        <DishFavoriteButton dish={dish} />
      </div>
      <div className="dish-tile__body">
        <h3 className="dish-tile__name">
          {dish.name}
          {count > 0 && <span className="in-cart">{count}</span>}
        </h3>
        {dish.description && <p className="dish-tile__desc">{dish.description}</p>}
        <p className="dish-tile__price">{formatMoney(dish.price)}</p>
        <Button block icon={available ? 'cart' : undefined} disabled={!available} onClick={onOpen}>
          {available ? k('addToCart') : k('outOfStock')}
        </Button>
      </div>
    </article>
  )
}

function DishModal({ dish, restaurant, onClose }) {
  const cart = useCart()
  const toast = useToast()
  const { k } = useT('customer.restaurant')
  const [qty, setQty] = useState(1)
  const [conflict, setConflict] = useState(false)
  if (!dish) return null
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
          <div className="row" style={{ width: '100%' }}>
            <div className="qty">
              <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label={k('decrease')}>
                <Icon name="minus" size={14} />
              </button>
              <span aria-live="polite">{qty}</span>
              <button type="button" onClick={() => setQty((q) => Math.min(20, q + 1))} aria-label={k('increase')}>
                <Icon name="plus" size={14} />
              </button>
            </div>
            <Button className="spacer" onClick={() => add()} data-autofocus>
              {k('addToOrder', { amount: formatMoney(Number(dish.price) * qty) })}
            </Button>
          </div>
        }
      >
        {dish.image && <img className="dish-modal__photo" src={dish.image} alt={dish.name} />}
        <p className="text-muted">{dish.description || k('freshly')}</p>
        <p className="price" style={{ marginTop: 12, fontSize: 'var(--text-lg)' }}>{formatMoney(dish.price)}</p>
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

export default function RestaurantPage() {
  const { restaurantId } = useParams()
  const { hash } = useLocation()
  const { db, version, actions } = useData()
  const { t, k } = useT('customer.restaurant')
  const cart = useCart()
  const { loadMenu } = actions
  useEffect(() => {
    loadMenu?.(Number(restaurantId)).catch(() => {})
  }, [loadMenu, restaurantId])
  const [dish, setDish] = useState(null)
  const rid = Number(restaurantId)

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

  useEffect(() => {
    if (!hash) return
    document.querySelector(hash)?.scrollIntoView({ block: 'center' })
  }, [hash, data])

  if (!data) {
    return <EmptyState icon="store" title={t('admin.restaurants.notFound')} body={k('notFoundBody')} action={<ButtonLink to="/eat/discover" variant="secondary">{t('customer.discover.title')}</ButtonLink>} />
  }
  const { restaurant, categories } = data
  const inCart = (id) => (cart.restaurantId === rid ? cart.lines.find((l) => l.id === id)?.quantity : 0)
  const cartHere = cart.restaurantId === rid && cart.count > 0

  return (
    <>
      <div className="r-cover">
        <Media src={restaurant.image} alt={restaurant.name} />
        <FavoriteButton restaurant={restaurant} />
        <div className="r-cover__body">
          <p style={{ opacity: 0.85 }}>
            {[cuisineLabel(restaurant.cuisine), priceLevel(restaurant.price_level), restaurant.neighborhood].filter(Boolean).join(' · ')}
          </p>
          <h1 className="r-cover__title">{restaurant.name}</h1>
        </div>
      </div>

      <div className="r-layout">
        <div>
          <div className="row row--wrap" style={{ '--gap': '16px' }}>
            <Rating value={restaurant.rating} count={restaurant.review_count} />
            {restaurant.opening_hours && (
              <span className="text-sm text-muted row" style={{ '--gap': '6px' }}>
                <Icon name="clock" size={16} /> {restaurant.opening_hours}
              </span>
            )}
            <span className="text-sm text-muted row" style={{ '--gap': '6px' }}>
              <Icon name="pin" size={16} /> {restaurant.address}
            </span>
          </div>
          <p style={{ marginTop: 12 }} className="text-muted">{restaurant.description}</p>

          {!restaurant.accepts_online_orders && (
            <div style={{ marginTop: 16 }}>
              <Alert tone="info">{k('noOnline')}</Alert>
            </div>
          )}
          <nav className="menu-nav chips" aria-label={k('sections')} style={{ marginTop: 24 }}>
            {categories.map((c) => (
              <a key={c.id} href={`#cat-${c.id}`} className="chip">
                {c.name}
              </a>
            ))}
            <a href="#reviews" className="chip">
              {t('customer.reviews.title')}
            </a>
          </nav>

          {categories.length === 0 && <EmptyState icon="book" title={k('menuSoon')} body={k('menuSoonBody')} />}
          {categories.map((c) => (
            <section key={c.id} id={`cat-${c.id}`} className="menu-section" aria-labelledby={`cat-title-${c.id}`}>
              <h2 id={`cat-title-${c.id}`} className="menu-section__title">{c.name}</h2>
              {c.description && <p className="text-sm text-muted">{c.description}</p>}
              <div className="dish-list">
                {c.items.map((i) => (
                  <DishCard key={i.id} dish={i} count={inCart(i.id)} onOpen={() => setDish(i)} />
                ))}
              </div>
            </section>
          ))}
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
          <Card title={k('about')}>
            <DetailList
              items={[
                [t('auth.fields.phone'), <a key="p" href={`tel:${restaurant.phone}`}>{restaurant.phone}</a>],
                [k('hours'), restaurant.opening_hours || k('notPublished')],
                [t('customer.discover.price'), priceLevel(restaurant.price_level)],
              ]}
            />
            <div className="chips" style={{ marginTop: 16, flexWrap: 'wrap' }}>
              {restaurant.tags.map((tag) => (
                <span key={tag} className="badge">{tag}</span>
              ))}
            </div>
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

      {dish && <DishModal key={dish.id} dish={dish} restaurant={restaurant} onClose={() => setDish(null)} />}
    </>
  )
}
