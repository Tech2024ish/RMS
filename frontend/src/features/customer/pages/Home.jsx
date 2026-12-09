import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ButtonLink, EmptyState, Icon, Input, StatusBadge } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { categoryRestaurant, itemSales, publicRestaurants } from '../../../data/selectors'
import { formatMoney, formatRelative } from '../../../utils/format'
import { Media, RestaurantCard } from '../components/RestaurantCard'

export const CUISINE_CHIPS = [
  ['Mediterranean', 'leaf'],
  ['Asian', 'fish'],
  ['Indian', 'flame'],
  ['Pizza', 'utensils'],
  ['Japanese', 'fish'],
  ['Steakhouse', 'flame'],
  ['Burgers', 'utensils'],
  ['Healthy', 'leaf'],
]

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Home() {
  const { db, version, user, session } = useData()
  const cart = useCart()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const isCustomer = session?.experience === 'customer'

  const data = useMemo(() => {
    const restaurants = publicRestaurants(db)
    const likes = user?.preferences?.cuisines ?? []
    const recentOrders = isCustomer ? db.orders.filter((o) => o.customer_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3) : []
    const sales = itemSales(db.orders.slice(-600)).slice(0, 8)
    const dishes = sales
      .map((s) => {
        const item = db.items.find((i) => i.id === s.menu_item_id)
        const rid = item && categoryRestaurant(db, item.category)
        const restaurant = restaurants.find((r) => r.id === rid)
        return item && restaurant && item.is_available ? { item, restaurant } : null
      })
      .filter(Boolean)
      .slice(0, 6)
    return {
      featured: [...restaurants].sort((a, b) => (likes.includes(b.cuisine) - likes.includes(a.cuisine)) || b.rating - a.rating).slice(0, 4),
      popular: [...restaurants].sort((a, b) => b.review_count - a.review_count),
      dishes,
      recentOrders,
      restaurants,
    }
  }, [db, version, user, isCustomer]) // eslint-disable-line react-hooks/exhaustive-deps

  const search = (e) => {
    e.preventDefault()
    navigate(`/eat/discover${query ? `?q=${encodeURIComponent(query)}` : ''}`)
  }

  return (
    <>
      <section>
        <p className="text-muted">{isCustomer ? `${greeting()}, ${user.first_name || 'there'}` : greeting()}</p>
        <h1 className="c-greeting">What are you in the mood for?</h1>
        <form className="c-search" onSubmit={search} role="search">
          <Input icon="search" type="search" aria-label="Search restaurants, cuisines or dishes" placeholder="Search restaurants, cuisines or neighbourhoods" value={query} onChange={(e) => setQuery(e.target.value)} />
        </form>
      </section>

      <section className="c-section" aria-label="Food categories">
        <div className="chips">
          {CUISINE_CHIPS.map(([c, icon]) => (
            <Link key={c} to={`/eat/discover?cuisine=${encodeURIComponent(c)}`} className="chip">
              <Icon name={icon} size={16} /> {c}
            </Link>
          ))}
        </div>
      </section>

      {cart.count > 0 && (
        <section className="c-section">
          <Link to="/eat/cart" className="c-list-card" style={{ borderColor: 'var(--color-primary)' }}>
            <span className="stat__icon" style={{ background: 'var(--color-primary-soft)', color: 'var(--color-primary)' }}>
              <Icon name="bag" />
            </span>
            <span className="spacer">
              <span className="strong" style={{ display: 'block' }}>Your order is waiting</span>
              <span className="text-sm text-muted">
                {cart.count} items · {formatMoney(cart.subtotal, { currency: db.restaurants.find((r) => r.id === cart.restaurantId)?.currency })} from {db.restaurants.find((r) => r.id === cart.restaurantId)?.name}
              </span>
            </span>
            <Icon name="chevronRight" />
          </Link>
        </section>
      )}

      <section className="c-section">
        <div className="c-section__head">
          <h2 className="c-section__title">Featured tonight</h2>
          <Link to="/eat/discover" className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
            See all
          </Link>
        </div>
        <div className="r-grid">
          {data.featured.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      </section>

      <section className="c-section">
        <div className="c-section__head">
          <h2 className="c-section__title">Recommended dishes</h2>
        </div>
        <div className="r-scroll">
          {data.dishes.map(({ item, restaurant }) => (
            <Link key={item.id} to={`/eat/r/${restaurant.id}#dish-${item.id}`} className="c-list-card">
              <span className="thumb">
                <Media src={restaurant.image} />
              </span>
              <span style={{ minWidth: 0 }}>
                <span className="strong truncate" style={{ display: 'block' }}>{item.name}</span>
                <span className="text-sm text-muted truncate" style={{ display: 'block' }}>{restaurant.name}</span>
                <span className="price text-sm">{formatMoney(item.price, { currency: restaurant.currency })}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section className="c-section">
        <div className="c-section__head">
          <h2 className="c-section__title">Popular near you</h2>
        </div>
        <div className="r-scroll">
          {data.popular.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      </section>

      <section className="c-section">
        <div className="c-section__head">
          <h2 className="c-section__title">Your recent orders</h2>
          {isCustomer && data.recentOrders.length > 0 && (
            <Link to="/eat/orders" className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
              Order history
            </Link>
          )}
        </div>
        {isCustomer ? (
          data.recentOrders.length ? (
            <div className="grid grid--3">
              {data.recentOrders.map((o) => {
                const r = data.restaurants.find((x) => x.id === o.restaurant_id)
                return (
                  <Link key={o.id} to={`/eat/orders/${o.id}`} className="c-list-card">
                    <span className="thumb">
                      <Media src={r?.image} />
                    </span>
                    <span className="spacer" style={{ minWidth: 0 }}>
                      <span className="strong truncate" style={{ display: 'block' }}>{r?.name}</span>
                      <span className="text-xs text-muted">{formatRelative(o.created_at)} · {formatMoney(o.total, { currency: r?.currency })}</span>
                    </span>
                    <StatusBadge status={o.status} />
                  </Link>
                )
              })}
            </div>
          ) : (
            <EmptyState icon="bag" title="No orders yet" body="Your orders will appear here so you can reorder in a tap." />
          )
        ) : (
          <div className="card" style={{ padding: 24 }}>
            <div className="row row--wrap row--between">
              <div>
                <p className="strong">Sign in to see your orders and bookings</p>
                <p className="text-sm text-muted">Save favourites and reorder in one tap.</p>
              </div>
              <div className="row">
                <ButtonLink to="/register" variant="secondary">
                  Create account
                </ButtonLink>
                <ButtonLink to="/sign-in">Sign in</ButtonLink>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  )
}
