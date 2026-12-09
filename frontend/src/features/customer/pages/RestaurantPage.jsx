import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DetailList, EmptyState, Icon, Modal, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { menuCategories, menuItems, publicRestaurants } from '../../../data/selectors'
import { formatMoney, useCurrency } from '../../../utils/format'
import { FavoriteButton, Media, priceLevel, Rating } from '../components/RestaurantCard'
import { Reviews } from '../components/Reviews'

function DishModal({ dish, restaurant, onClose }) {
  const cart = useCart()
  const toast = useToast()
  const [qty, setQty] = useState(1)
  const [conflict, setConflict] = useState(false)
  if (!dish) return null
  const add = (force = false) => {
    if (!force && cart.restaurantId && cart.restaurantId !== restaurant.id && cart.count > 0) return setConflict(true)
    cart.add(restaurant.id, dish, qty)
    toast.success(`${qty}× ${dish.name} added`, `${formatMoney(Number(dish.price) * qty)}`)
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
              <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label="Decrease quantity">
                <Icon name="minus" size={14} />
              </button>
              <span aria-live="polite">{qty}</span>
              <button type="button" onClick={() => setQty((q) => Math.min(20, q + 1))} aria-label="Increase quantity">
                <Icon name="plus" size={14} />
              </button>
            </div>
            <Button className="spacer" onClick={() => add()} data-autofocus>
              Add to order · {formatMoney(Number(dish.price) * qty)}
            </Button>
          </div>
        }
      >
        {dish.image && <img className="dish-modal__photo" src={dish.image} alt={dish.name} />}
        <p className="text-muted">{dish.description || 'Freshly prepared to order.'}</p>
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
        title="Start a new order?"
        body="Your order has dishes from another restaurant. Orders go to one restaurant at a time, so adding this dish clears your current order."
        confirmLabel="Start new order"
      />
    </>
  )
}

export default function RestaurantPage() {
  const { restaurantId } = useParams()
  const { hash } = useLocation()
  const { db, version, actions } = useData()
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
    return <EmptyState icon="store" title="Restaurant not found" body="It may be closed or no longer listed." action={<ButtonLink to="/eat/discover" variant="secondary">Discover restaurants</ButtonLink>} />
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
            {[restaurant.cuisine, priceLevel(restaurant.price_level), restaurant.neighborhood].filter(Boolean).join(' · ')}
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
              <Alert tone="info">This restaurant is not taking online orders right now. You can still browse the menu.</Alert>
            </div>
          )}
          <nav className="menu-nav chips" aria-label="Menu sections" style={{ marginTop: 24 }}>
            {categories.map((c) => (
              <a key={c.id} href={`#cat-${c.id}`} className="chip">
                {c.name}
              </a>
            ))}
            <a href="#reviews" className="chip">
              Reviews
            </a>
          </nav>

          {categories.length === 0 && <EmptyState icon="book" title="Menu coming soon" body="This restaurant has not published its menu yet." />}
          {categories.map((c) => (
            <section key={c.id} id={`cat-${c.id}`} className="menu-section" aria-labelledby={`cat-title-${c.id}`}>
              <h2 id={`cat-title-${c.id}`} className="menu-section__title">{c.name}</h2>
              {c.description && <p className="text-sm text-muted">{c.description}</p>}
              <div className="dish-list">
                {c.items.map((i) => (
                  <button key={i.id} id={`dish-${i.id}`} type="button" className="dish-row" disabled={!i.is_available} onClick={() => setDish(i)} style={!i.is_available ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}>
                    <span className="dish-row__body">
                      <span className="row" style={{ '--gap': '8px' }}>
                        <span className="strong">{i.name}</span>
                        {inCart(i.id) > 0 && <span className="in-cart">{inCart(i.id)}</span>}
                      </span>
                      <span className="dish-row__desc">{i.description}</span>
                      <span className="price text-sm" style={{ marginTop: 'auto' }}>{i.is_available ? formatMoney(i.price) : 'Unavailable today'}</span>
                    </span>
                    {i.image && (
                      <span className="dish-row__photo">
                        <img src={i.image} alt="" loading="lazy" />
                      </span>
                    )}
                    {i.is_available && (
                      <span className="dish-row__add" aria-hidden>
                        <Icon name="plus" size={18} />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          ))}
          <section id="reviews" className="menu-section">
            <Reviews restaurant={restaurant} />
          </section>
        </div>

        <aside className="r-layout__aside stack">
          <Card title="Book a table">
            {restaurant.accepts_reservations ? (
              <div className="stack">
                <p className="text-sm text-muted">Choose a date, party size and time. Confirmation is instant once the restaurant accepts.</p>
                <ButtonLink to={`/eat/r/${restaurant.id}/book`} block icon="calendar">
                  Find a table
                </ButtonLink>
              </div>
            ) : (
              <Alert tone="info">Walk-ins only. This restaurant does not take reservations.</Alert>
            )}
          </Card>
          <Card title="About">
            <DetailList
              items={[
                ['Phone', <a key="p" href={`tel:${restaurant.phone}`}>{restaurant.phone}</a>],
                ['Hours', restaurant.opening_hours || 'Not published'],
                ['Price', priceLevel(restaurant.price_level)],
              ]}
            />
            <div className="chips" style={{ marginTop: 16, flexWrap: 'wrap' }}>
              {restaurant.tags.map((t) => (
                <span key={t} className="badge">{t}</span>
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
              View order
            </span>
            <span className="tabular">{formatMoney(cart.subtotal)}</span>
          </Link>
        </div>
      )}

      {dish && <DishModal key={dish.id} dish={dish} restaurant={restaurant} onClose={() => setDish(null)} />}
    </>
  )
}
