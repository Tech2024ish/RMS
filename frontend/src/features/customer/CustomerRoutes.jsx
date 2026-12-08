import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../../components/brand/Logo'
import { Avatar, ButtonLink, DropdownMenu, Icon } from '../../components/ui'
import { useCart } from '../../context/AppContexts'
import { useData } from '../../data/store'
import { fullName } from '../../utils/format'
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

const NAV = [
  { to: '/eat', label: 'Home', icon: 'dashboard', end: true },
  { to: '/eat/discover', label: 'Discover', icon: 'search' },
  { to: '/eat/favorites', label: 'Favorites', icon: 'heart' },
  { to: '/eat/orders', label: 'My orders', icon: 'bag' },
  { to: '/eat/reservations', label: 'Reservations', icon: 'calendar' },
]

const TABS = [
  { to: '/eat', label: 'Home', icon: 'dashboard', end: true },
  { to: '/eat/discover', label: 'Discover', icon: 'search' },
  { to: '/eat/orders', label: 'Orders', icon: 'bag' },
  { to: '/eat/reservations', label: 'Bookings', icon: 'calendar' },
  { to: '/eat/profile', label: 'Profile', icon: 'user' },
]

/** Browsing is public; anything personal asks the guest to sign in first. */
function RequireCustomer() {
  const { session } = useData()
  const location = useLocation()
  if (!session) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />
  if (session.experience !== 'customer') return <Navigate to={session.experience === 'admin' ? '/admin' : '/app'} replace />
  return <Outlet />
}

function CustomerLayout() {
  const { user, session, actions } = useData()
  const cart = useCart()
  const navigate = useNavigate()
  const isCustomer = session?.experience === 'customer'
  return (
    <div className="customer">
      <header className="customer-header">
        <div className="container customer-header__inner">
          <Link to="/eat" aria-label="RMS guest home">
            <Logo size={28} />
          </Link>
          <nav className="customer-nav" aria-label="Main">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="row" style={{ marginLeft: 'auto', '--gap': '8px' }}>
            <Link to="/" className="btn btn--ghost btn--icon" aria-label="Go to RMS homepage" title="Go to RMS homepage">
              <Icon name="home" />
            </Link>
            <Link to="/eat/cart" className="btn btn--ghost btn--icon cart-button" aria-label={`Cart, ${cart.count} items`}>
              <Icon name="bag" />
              {cart.count > 0 && <span className="cart-button__count">{cart.count}</span>}
            </Link>
            {isCustomer ? (
              <DropdownMenu
                trigger={(p) => (
                  <button type="button" className="user-chip" onClick={p.toggle} aria-expanded={p['aria-expanded']} aria-haspopup="menu" aria-label="Account menu">
                    <Avatar name={fullName(user)} size={32} />
                  </button>
                )}
                items={[
                  { heading: user.email },
                  { label: 'Profile', icon: 'user', onClick: () => navigate('/eat/profile') },
                  { label: 'My orders', icon: 'bag', onClick: () => navigate('/eat/orders') },
                  { label: 'Reservations', icon: 'calendar', onClick: () => navigate('/eat/reservations') },
                  { label: 'RMS website', icon: 'home', onClick: () => navigate('/') },
                  { divider: true },
                  {
                    label: 'Sign out',
                    icon: 'logout',
                    danger: true,
                    onClick: () => {
                      actions.logout()
                      navigate('/eat')
                    },
                  },
                ]}
              />
            ) : (
              <ButtonLink to="/sign-in" size="sm" variant="secondary">
                Sign in
              </ButtonLink>
            )}
          </div>
        </div>
      </header>
      <main id="main" className="container customer-main">
        <Outlet />
      </main>
      <nav className="tabbar" aria-label="Main">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end}>
            <Icon name={t.icon} size={22} />
            {t.label}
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
