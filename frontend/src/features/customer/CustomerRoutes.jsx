import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../../components/brand/Logo'
import { Avatar, ButtonLink, DropdownMenu, Icon, LanguageSwitcher, PageLoader, ThemeToggle } from '../../components/ui'
import { useI18n } from '../../i18n/I18nProvider'
import { useCart } from '../../context/AppContexts'
import { useData } from '../../data/store'
import { fullName, useCurrency } from '../../utils/format'
import './customer.css'
import Home from './pages/Home'
import Discover from './pages/Discover'
import RestaurantPage from './pages/RestaurantPage'
import Book from './pages/Book'
import Cart from './pages/Cart'
import Checkout from './pages/Checkout'
import { OrderTracking, Orders } from './pages/Orders'
import { ReservationConfirmation, Reservations } from './pages/Reservations'
import Favorites from './pages/Favorites'
import Profile from './pages/Profile'

// `key` names the label in the locale files (customer.nav.* / customer.tabs.*).
const NAV = [
  { to: '/eat', key: 'home', icon: 'dashboard', end: true },
  { to: '/eat/discover', key: 'discover', icon: 'search' },
  { to: '/eat/favorites', key: 'favorites', icon: 'heart' },
  { to: '/eat/orders', key: 'orders', icon: 'bag' },
  { to: '/eat/reservations', key: 'reservations', icon: 'calendar' },
]

const TABS = [
  { to: '/eat', key: 'home', icon: 'dashboard', end: true },
  { to: '/eat/discover', key: 'discover', icon: 'search' },
  { to: '/eat/orders', key: 'orders', icon: 'bag' },
  { to: '/eat/reservations', key: 'bookings', icon: 'calendar' },
  { to: '/eat/profile', key: 'profile', icon: 'user' },
]

/** Browsing is public; anything personal asks the guest to sign in first. */
function RequireCustomer() {
  const { session, booting } = useData()
  const { t } = useI18n()
  const location = useLocation()
  // While a stored session is being restored, wait instead of sending the guest to sign in.
  if (booting) return <PageLoader label={t('common.restoring')} />
  if (!session) return <Navigate to="/sign-in" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />
  if (session.experience !== 'customer') return <Navigate to={session.experience === 'admin' ? '/admin' : '/app'} replace />
  return <Outlet />
}

function CustomerLayout() {
  const { user, session, actions } = useData()
  const cart = useCart()
  const navigate = useNavigate()
  const { t } = useI18n()
  const isCustomer = session?.experience === 'customer'
  useCurrency() // pages about one restaurant switch to its currency
  return (
    <div className="customer">
      <header className="customer-header">
        <div className="container customer-header__inner">
          <Link to="/eat" aria-label="RMS">
            <Logo size={28} />
          </Link>
          <nav className="customer-nav" aria-label={t('customer.mainNav')}>
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}>
                {t(`customer.nav.${n.key}`)}
              </NavLink>
            ))}
          </nav>
          <div className="row" style={{ marginLeft: 'auto', '--gap': '4px' }}>
            <Link to="/" className="btn btn--ghost btn--icon hide-mobile" aria-label={t('common.goHome')} title={t('common.goHome')}>
              <Icon name="home" />
            </Link>
            <LanguageSwitcher compact />
            <ThemeToggle />
            <Link to="/eat/cart" className="btn btn--ghost btn--icon cart-button" aria-label={t('customer.cart', { count: cart.count })}>
              <Icon name="cart" />
              {cart.count > 0 && (
                <span className="cart-button__count" key={cart.count} aria-hidden="true">
                  {cart.count > 99 ? '99+' : cart.count}
                </span>
              )}
            </Link>
            {isCustomer ? (
              <DropdownMenu
                trigger={(p) => (
                  <button type="button" className="user-chip" onClick={p.toggle} aria-expanded={p['aria-expanded']} aria-haspopup="menu" aria-label={t('common.accountMenu')}>
                    <Avatar name={fullName(user)} size={32} />
                  </button>
                )}
                items={[
                  { heading: user.email },
                  { label: t('common.profile'), icon: 'user', onClick: () => navigate('/eat/profile') },
                  { label: t('customer.nav.orders'), icon: 'bag', onClick: () => navigate('/eat/orders') },
                  { label: t('customer.nav.reservations'), icon: 'calendar', onClick: () => navigate('/eat/reservations') },
                  { label: t('customer.nav.favorites'), icon: 'heart', onClick: () => navigate('/eat/favorites') },
                  { label: t('customer.nav.help'), icon: 'mail', onClick: () => navigate('/#contact') },
                  { label: t('common.website'), icon: 'home', onClick: () => navigate('/') },
                  { divider: true },
                  {
                    label: t('common.signOut'),
                    icon: 'logout',
                    danger: true,
                    onClick: () => {
                      // The cart (and any allergy notes in it) is not left behind on a shared device.
                      cart.clear()
                      actions.logout()
                      navigate('/eat', { replace: true })
                    },
                  },
                ]}
              />
            ) : (
              <ButtonLink to="/sign-in" size="sm" variant="secondary">
                {t('common.signIn')}
              </ButtonLink>
            )}
          </div>
        </div>
      </header>
      <main id="main" className="container customer-main">
        <Outlet />
      </main>
      <footer className="customer-footer container">
        <span>{t('customer.footer.help')}</span>
        <Link to="/#contact">{t('customer.footer.contact')}</Link>
      </footer>
      <nav className="tabbar" aria-label={t('customer.mainNav')}>
        {TABS.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.end}>
            <Icon name={tab.icon} size={22} />
            {t(`customer.tabs.${tab.key}`)}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

export default function CustomerRoutes() {
  return (
    <Routes>
      <Route element={<CustomerLayout />}>
        <Route index element={<Home />} />
        <Route path="discover" element={<Discover />} />
        <Route path="r/:restaurantId" element={<RestaurantPage />} />
        <Route path="cart" element={<Cart />} />
        <Route element={<RequireCustomer />}>
          <Route path="r/:restaurantId/book" element={<Book />} />
          <Route path="checkout" element={<Checkout />} />
          <Route path="orders" element={<Orders />} />
          <Route path="orders/:orderId" element={<OrderTracking />} />
          <Route path="reservations" element={<Reservations />} />
          <Route path="reservations/:reservationId" element={<ReservationConfirmation />} />
          <Route path="favorites" element={<Favorites />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route path="*" element={<Navigate to="/eat" replace />} />
      </Route>
    </Routes>
  )
}
