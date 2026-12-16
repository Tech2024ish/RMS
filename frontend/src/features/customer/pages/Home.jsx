import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ButtonLink, EmptyState, Icon, Input, StatusBadge } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { categoryRestaurant, itemSales, publicRestaurants } from '../../../data/selectors'
import { formatMoney, formatRelative } from '../../../utils/format'
import { Media, RestaurantCard } from '../components/RestaurantCard'
import { DishCard } from '../components/DishCard'
import { useT } from '../../../i18n/I18nProvider'
import { cuisineLabel } from '../../shared/cuisines'

// Values match restaurant.cuisine (stored in English); labels come from cuisineLabel().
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

function dayPart() {
  const h = new Date().getHours()
  return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
}

export default function Home() {
  const { db, version, user, session, actions } = useData()
  const { k } = useT('customer.home')
  const cart = useCart()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const isCustomer = session?.experience === 'customer'
  const loadFeatured = actions.loadFeaturedDishes
  useEffect(() => {
    loadFeatured?.().catch(() => {})
  }, [loadFeatured])
  // Dishes are added to the cart on their restaurant's page, in that restaurant's currency.
  const openDish = (dish) => navigate(`/eat/r/${dish.restaurant_id}#dish-${dish.id}`, { state: { openDish: dish.id } })

  const data = useMemo(() => {
    const restaurants = publicRestaurants(db)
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
        <p className="text-muted">{isCustomer && user.first_name ? k(`greetingName.${dayPart()}`, { name: user.first_name }) : k(`greeting.${dayPart()}`)}</p>
        <h1 className="c-greeting">{k('mood')}</h1>
        <form className="c-search" onSubmit={search} role="search">
          <Input icon="search" type="search" aria-label={k('searchLabel')} placeholder={k('searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </form>
      </section>

      <section className="c-section" aria-label={k('categories')}>
        <div className="chips">
          {CUISINE_CHIPS.map(([c, icon]) => (
            <Link key={c} to={`/eat/discover?cuisine=${encodeURIComponent(c)}`} className="chip">
              <Icon name={icon} size={16} /> {cuisineLabel(c)}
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
              <span className="strong" style={{ display: 'block' }}>{k('waiting')}</span>
              <span className="text-sm text-muted">
                {k('waitingBody', { count: cart.count, amount: formatMoney(cart.subtotal, { currency: db.restaurants.find((r) => r.id === cart.restaurantId)?.currency }), name: db.restaurants.find((r) => r.id === cart.restaurantId)?.name })}
              </span>
            </span>
            <Icon name="chevronRight" />
          </Link>
        </section>
      )}

      <section className="c-section">
        <div className="c-section__head">
          <h2 className="c-section__title">{k('featured')}</h2>
          <Link to="/eat/discover" className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
            {k('seeAll')}
          </Link>
        </div>
        {db.featuredDishes?.length ? (
          <div className="dish-list featured-dishes">
            {db.featuredDishes.map((d) => (
              <DishCard key={d.id} dish={d} restaurant={{ id: d.restaurant_id, name: d.restaurant_name }} currency={d.currency} onOpen={() => openDish(d)} />
            ))}
          </div>
        ) : db.featuredLoaded ? (
          <EmptyState icon="utensils" title={k('noDishes')} body={k('noDishesBody')} />
        ) : null}
      </section>

      <section className="c-section">
        <div className="c-section__head">
          <h2 className="c-section__title">{k('dishes')}</h2>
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
          <h2 className="c-section__title">{k('popular')}</h2>
        </div>
        <div className="r-scroll">
          {data.popular.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      </section>

      <section className="c-section">
        <div className="c-section__head">
          <h2 className="c-section__title">{k('recent')}</h2>
          {isCustomer && data.recentOrders.length > 0 && (
            <Link to="/eat/orders" className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
              {k('history')}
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
            <EmptyState icon="bag" title={k('noOrders')} body={k('noOrdersBody')} />
          )
        ) : (
          <div className="card" style={{ padding: 24 }}>
            <div className="row row--wrap row--between">
              <div>
                <p className="strong">{k('signInPrompt')}</p>
                <p className="text-sm text-muted">{k('signInBody')}</p>
              </div>
              <div className="row">
                <ButtonLink to="/register" variant="secondary">
                  {k('createAccount')}
                </ButtonLink>
                <ButtonLink to="/sign-in">{k('signIn')}</ButtonLink>
              </div>
            </div>
          </div>
        )}
      </section>
    </>
  )
}
