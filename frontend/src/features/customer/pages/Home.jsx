import { useEffect, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ButtonLink, EmptyState, Icon, StatusBadge } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { publicRestaurants } from '../../../data/selectors'
import { formatDate, formatMoney, formatRelative, formatTime, today } from '../../../utils/format'
import { Media, RestaurantCard } from '../components/RestaurantCard'
import { DishCard } from '../components/DishCard'
import { DishGridSkeleton, LoadFailed, RestaurantGridSkeleton } from '../components/GuestUI'
import { sortRestaurants } from '../lib/discovery'
import { DiscoverySection } from '../components/DiscoverySection'
import { Recommendations } from '../components/Recommendations'
import { upcomingBookings } from '../lib/cart'
import { useT } from '../../../i18n/I18nProvider'

function dayPart() {
  const h = new Date().getHours()
  return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
}

function SectionHead({ title, link, linkLabel }) {
  return (
    <div className="c-section__head">
      <h2 className="c-section__title">{title}</h2>
      {link && (
        <Link to={link} className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
          {linkLabel}
        </Link>
      )}
    </div>
  )
}

export default function Home() {
  const { db, version, user, session, actions } = useData()
  const { t, k } = useT('customer.home')
  const cart = useCart()
  const navigate = useNavigate()
  const isCustomer = session?.experience === 'customer'
  const loadFeatured = actions.loadFeaturedDishes
  useEffect(() => {
    loadFeatured?.().catch(() => {})
  }, [loadFeatured])
  // Dishes are added to the cart on their restaurant's page, in that restaurant's currency.
  const openDish = (dish) => navigate(`/eat/r/${dish.restaurant_id}#dish-${dish.id}`, { state: { openDish: dish.id } })

  const data = useMemo(() => {
    const restaurants = publicRestaurants(db)
    const mine = isCustomer ? db.orders.filter((o) => o.customer_id === user.id) : []
    return {
      restaurants,
      popular: sortRestaurants(restaurants, 'recommended').slice(0, 10),
      recentOrders: [...mine].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 3),
      nextBooking: isCustomer ? upcomingBookings(db.reservations, null, today())[0] : null,
    }
  }, [db, version, user, isCustomer]) // eslint-disable-line react-hooks/exhaustive-deps

  const cartRestaurant = data.restaurants.find((r) => r.id === cart.restaurantId)
  const bookingRestaurant = data.nextBooking && data.restaurants.find((r) => r.id === data.nextBooking.restaurant_id)
  const retry = () => actions.loadRestaurants().catch(() => {})

  return (
    <>
      <section className="c-hero">
        <p className="text-muted">{isCustomer && user.first_name ? k(`greetingName.${dayPart()}`, { name: user.first_name }) : k(`greeting.${dayPart()}`)}</p>
        <h1 className="c-greeting">{k('mood')}</h1>
      </section>

      <DiscoverySection />
      <Recommendations />

      {(cart.count > 0 || bookingRestaurant) && (
        <section className="c-section grid grid--2" aria-label={k('shortcuts')}>
          {cart.count > 0 && (
            <Link to="/eat/cart" className="c-list-card c-list-card--accent">
              <span className="stat__icon" style={{ background: 'var(--color-primary-soft)', color: 'var(--color-primary)' }}>
                <Icon name="bag" />
              </span>
              <span className="spacer" style={{ minWidth: 0 }}>
                <span className="strong" style={{ display: 'block' }}>{k('waiting')}</span>
                <span className="text-sm text-muted">{k('waitingBody', { count: cart.count, amount: formatMoney(cart.subtotal, { currency: cartRestaurant?.currency }), name: cartRestaurant?.name ?? '' })}</span>
              </span>
              <Icon name="chevronRight" />
            </Link>
          )}
          {bookingRestaurant && (
            <Link to={`/eat/reservations/${data.nextBooking.id}`} className="c-list-card">
              <span className="stat__icon" style={{ background: 'var(--color-success-soft)', color: 'var(--color-success)' }}>
                <Icon name="calendar" />
              </span>
              <span className="spacer" style={{ minWidth: 0 }}>
                <span className="strong truncate" style={{ display: 'block' }}>{k('nextBooking', { name: bookingRestaurant.name })}</span>
                <span className="text-sm text-muted">
                  {formatDate(data.nextBooking.reservation_date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(data.nextBooking.start_time)} · {t('business.guests', { count: data.nextBooking.party_size })}
                </span>
              </span>
              <StatusBadge status={data.nextBooking.status} />
            </Link>
          )}
        </section>
      )}

      <section className="c-section">
        <SectionHead title={k('featured')} />
        {db.featuredDishes?.length ? (
          <div className="dish-list featured-dishes">
            {db.featuredDishes.map((d) => (
              <DishCard key={d.id} dish={d} restaurant={{ id: d.restaurant_id, name: d.restaurant_name }} currency={d.currency} onOpen={() => openDish(d)} />
            ))}
          </div>
        ) : db.featuredLoaded ? (
          <EmptyState icon="utensils" title={k('noDishes')} body={k('noDishesBody')} />
        ) : (
          <DishGridSkeleton count={4} />
        )}
      </section>

      <section className="c-section">
        <SectionHead title={k('popular')} link="/eat/discover" linkLabel={k('seeAll')} />
        {db.restaurantsLoaded ? (
          data.popular.length ? (
            <div className="r-scroll">
              {data.popular.map((r) => (
                <RestaurantCard key={r.id} restaurant={r} />
              ))}
            </div>
          ) : (
            <EmptyState icon="store" title={t('customer.discover.noneYet')} body={t('customer.discover.noneYetBody')} />
          )
        ) : db.restaurantsError ? (
          <LoadFailed onRetry={retry} />
        ) : (
          <RestaurantGridSkeleton count={4} scroll />
        )}
      </section>

      <section className="c-section">
        <SectionHead title={k('recent')} link={isCustomer && data.recentOrders.length > 0 ? '/eat/orders' : null} linkLabel={k('history')} />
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
                      <span className="strong truncate" style={{ display: 'block' }}>{r?.name ?? o.restaurant_name}</span>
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
