import { useMemo, useState } from 'react'
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { Alert, Button, DropdownMenu, EmptyState, ButtonLink, Icon, PageLoader, PreferenceControls } from '../../components/ui'
import { Logo } from '../../components/brand/Logo'
import { useWorkspace } from '../../context/AppContexts'
import { useI18n } from '../../i18n/I18nProvider'
import { useData } from '../../data/store'
import { useActiveOrders, useInventory, useUpcomingReservations } from '../../data/gateway'
import { humanize, initials } from '../../utils/format'
import { API_MODE } from '../../api/config'
import './business.css'
import Overview from './pages/Overview'
import RestaurantProfile from './pages/RestaurantProfile'
import OperatingHours from './pages/OperatingHours'
import Menu from './pages/Menu'
import Tables from './pages/Tables'
import Reservations from './pages/Reservations'
import Orders from './pages/Orders'
import OrderDetail from './pages/OrderDetail'
import Payments from './pages/Payments'
import Inventory from './pages/Inventory'
import InventoryItemPage from './pages/InventoryItem'
import Team from './pages/Team'
import Roles from './pages/Roles'
import Reports from './pages/Reports'
import Analytics from './pages/Analytics'
import Audit from './pages/Audit'
import { AccountSettings, RestaurantSettings, SecuritySettings } from './pages/Settings'

/**
 * Pages above a role's level explain why instead of rendering. The menu already
 * hides them, but a typed or bookmarked URL still lands here. The backend still
 * enforces the same rule on every request.
 */
function RequirePermission({ permission, children }) {
  const { allowed, role } = useWorkspace()
  if (allowed(permission)) return children
  return (
    <EmptyState
      icon="lock"
      title="This page is not available for your role"
      body={`You are signed in as ${humanize(role)}. Ask your restaurant owner if you need access.`}
      action={<ButtonLink to="/app" icon="dashboard">Go to dashboard</ButtonLink>}
    />
  )
}

/** Signed in, but no restaurant yet: a new owner, or a team member waiting to be added. */
function NoRestaurantYet() {
  const { user, actions } = useData()
  const navigate = useNavigate()
  const [copied, setCopied] = useState(false)
  const { t } = useI18n()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(user.email)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="waiting">
      <header className="waiting__bar container">
        <Link to="/" aria-label="RMS website">
          <Logo size={28} />
        </Link>
        <div className="row" style={{ '--gap': '4px' }}>
          <PreferenceControls compactLanguage />
          <Button
            variant="ghost"
            size="sm"
            icon="logout"
            onClick={() => {
              actions.logout()
              navigate('/business/sign-in')
            }}
          >
            {t('common.signOut')}
          </Button>
        </div>
      </header>
      <main id="main" className="waiting__main container">
        <p className="eyebrow">Welcome{user?.first_name ? `, ${user.first_name}` : ''}</p>
        <h1 className="auth__title" style={{ marginTop: 8 }}>You are not part of a restaurant yet</h1>
        {API_MODE && (
          <div style={{ marginTop: 16, maxWidth: 720 }}>
            <Alert tone="info" title="Restaurant owners only, for now">
              The RMS API currently opens the workspace only for restaurants you own. Managers and staff can be added to a team, but cannot open
              their restaurant here until the API supports it. Your owner adds you with your account ID: <strong>{user?.id}</strong>.
            </Alert>
          </div>
        )}
        <div className="waiting__grid">
          <section className="card waiting__card">
            <span className="choice--path__icon"><Icon name="users" size={22} style={{ color: 'var(--color-primary)' }} /></span>
            <h2 className="card__title">Joining as a manager or staff?</h2>
            <p className="text-sm text-muted">
              {API_MODE ? (
                <>Send your account ID (<strong>{user?.id}</strong>) and email to your restaurant owner. They add you from <strong>Staff &amp; members</strong> and choose your role.</>
              ) : (
                <>Send this email to your restaurant owner. They add you from <strong>Staff &amp; members</strong> and choose your role. Then sign in again.</>
              )}
            </p>
            <div className="waiting__email">
              <span className="truncate strong">{user?.email}</span>
              <Button variant="secondary" size="sm" icon={copied ? 'check' : 'copy'} onClick={copy}>
                {copied ? t('common.copied') : t('common.copy')}
              </Button>
            </div>
            <Button variant="ghost" size="sm" icon="refresh" onClick={() => window.location.reload()}>
              I have been added, check again
            </Button>
          </section>
          <section className="card waiting__card">
            <span className="choice--path__icon"><Icon name="crown" size={22} style={{ color: 'var(--color-primary)' }} /></span>
            <h2 className="card__title">Opening a restaurant?</h2>
            <p className="text-sm text-muted">Set up your restaurant and you become its owner, with full control over the menu, tables, team and settings.</p>
            <ButtonLink to="/business/onboarding" icon="plus" style={{ marginTop: 'auto' }}>
              Create a restaurant
            </ButtonLink>
          </section>
        </div>
      </main>
    </div>
  )
}

function WorkspaceSwitcher() {
  const { restaurants, restaurant, role, switchTo } = useWorkspace()
  const navigate = useNavigate()
  const { t } = useI18n()
  if (!restaurant) return null
  return (
    <DropdownMenu
      align="left"
      trigger={(props) => (
        <button type="button" className="workspace-switcher" onClick={props.toggle} aria-expanded={props['aria-expanded']} aria-haspopup="menu" aria-label={t('business.switchRestaurant')}>
          <span className="workspace-switcher__badge">{initials(restaurant.name)}</span>
          <span className="workspace-switcher__meta">
            <span className="workspace-switcher__name truncate" style={{ display: 'block' }}>
              {restaurant.name}
            </span>
            <span className="workspace-switcher__role">{humanize(role)}</span>
          </span>
          <Icon name="chevronDown" size={16} />
        </button>
      )}
      items={[
        { heading: t('business.yourRestaurants') },
        ...restaurants.map((r) => ({ label: r.name, icon: r.id === restaurant.id ? 'check' : 'store', onClick: () => switchTo(r.id) })),
        { divider: true },
        { label: t('business.addRestaurant'), icon: 'plus', onClick: () => navigate('/business/onboarding') },
      ]}
    />
  )
}

export default function BusinessRoutes() {
  const { rid, restaurant, allowed, loading, error, refresh } = useWorkspace()
  const { t } = useI18n()
  // Counts for the sidebar and notifications; loaded once the restaurant is known.
  const ordersQuery = useActiveOrders(rid)
  const reservationsQuery = useUpcomingReservations(rid)
  const inventoryQuery = useInventory(rid)

  const { groups, notifications } = useMemo(() => {
    if (!rid) return { groups: [], notifications: [] }
    const activeOrders = (ordersQuery.data ?? []).filter((o) => ['pending', 'confirmed', 'preparing', 'ready'].includes(o.status))
    const pendingReservations = (reservationsQuery.data ?? []).filter((r) => r.status === 'pending')
    const lowStock = (inventoryQuery.data?.items ?? []).filter((i) => i.status === 'low' || i.status === 'out')
    // Order follows the frontend spec (section 4.1); visibility follows config/permissions.js.
    const navGroups = [
      { label: t('business.groups.overview'), items: [{ to: '/app', label: t('business.nav.dashboard'), icon: 'dashboard', end: true }] },
      {
        label: t('business.groups.operations'),
        items: [
          { to: '/app/orders', label: t('business.nav.orders'), icon: 'receipt', count: activeOrders.length },
          { to: '/app/reservations', label: t('business.nav.reservations'), icon: 'calendar', count: pendingReservations.length },
          { to: '/app/tables', label: t('business.nav.tables'), icon: 'table' },
          { to: '/app/menu', label: t('business.nav.menu'), icon: 'book' },
        ],
      },
      {
        label: t('business.groups.stock'),
        items: [
          { to: '/app/inventory', label: t('business.nav.inventory'), icon: 'package', count: lowStock.length },
          allowed('viewPayments') && { to: '/app/payments', label: t('business.nav.payments'), icon: 'card' },
        ],
      },
      {
        label: t('business.groups.insights'),
        items: [
          allowed('viewReports') && { to: '/app/reports', label: t('business.nav.reports'), icon: 'chart' },
          allowed('viewReports') && { to: '/app/analytics', label: t('business.nav.analytics'), icon: 'trend' },
          allowed('viewAudit') && { to: '/app/audit', label: t('business.nav.audit'), icon: 'history' },
        ],
      },
      {
        label: t('business.groups.team'),
        items: [
          allowed('viewMembers') && { to: '/app/team', label: t('business.nav.team'), icon: 'users' },
          { to: '/app/roles', label: t('business.nav.roles'), icon: 'shield' },
        ],
      },
      {
        label: t('business.groups.settings'),
        items: [
          allowed('viewRestaurant') && { to: '/app/restaurant', label: t('business.nav.restaurant'), icon: 'store' },
          allowed('viewRestaurant') && { to: '/app/hours', label: t('business.nav.hours'), icon: 'clock' },
          allowed('viewRestaurant') && { to: '/app/settings', label: t('business.nav.settings'), icon: 'settings' },
          { to: '/app/account', label: t('business.nav.account'), icon: 'user' },
          { to: '/app/security', label: t('business.nav.security'), icon: 'lock' },
        ],
      },
    ]
      .map((g) => ({ ...g, items: g.items.filter(Boolean) }))
      .filter((g) => g.items.length)
    const notes = [
      ...activeOrders
        .filter((o) => o.status === 'pending')
        .slice(0, 3)
        .map((o) => ({ id: `o${o.id}`, icon: 'receipt', tone: 'warning', title: t('business.notes.orderWaiting', { id: o.id }), body: t('business.notes.orderWaitingBody'), to: `/app/orders/${o.id}`, at: o.created_at })),
      ...pendingReservations.slice(0, 3).map((r) => ({ id: `r${r.id}`, icon: 'calendar', tone: 'info', title: t('business.notes.reservationPending'), body: t('business.notes.reservationBody', { size: r.party_size, date: r.reservation_date }), to: '/app/reservations', at: r.created_at })),
      ...lowStock.slice(0, 3).map((i) => ({ id: `i${i.id}`, icon: 'package', tone: 'danger', title: t(i.status === 'out' ? 'business.notes.outOfStock' : 'business.notes.runningLow', { name: i.name }), body: t('business.notes.stockBody'), to: `/app/inventory/${i.id}` })),
    ]
    return { groups: navGroups, notifications: notes }
  }, [ordersQuery.data, reservationsQuery.data, inventoryQuery.data, rid, allowed, t])

  if (loading) return <PageLoader label="Loading your restaurants" />
  if (error && !restaurant) {
    return (
      <EmptyState
        icon="alert"
        title="Your restaurants could not be loaded"
        body={error.message}
        action={<Button icon="refresh" onClick={refresh}>Try again</Button>}
      />
    )
  }
  if (!restaurant) return <NoRestaurantYet />

  return (
    <Routes>
      <Route
        element={
          <AppShell
            variant="business"
            groups={groups}
            sidebarTop={<WorkspaceSwitcher />}
            notifications={notifications}
            accountLinks={[
              { label: t('common.accountSettings'), icon: 'user', to: '/app/account' },
              { label: t('common.security'), icon: 'lock', to: '/app/security' },
            ]}
          />
        }
      >
        <Route index element={<Overview />} />
        <Route path="restaurant" element={<RequirePermission permission="viewRestaurant"><RestaurantProfile /></RequirePermission>} />
        <Route path="hours" element={<RequirePermission permission="viewRestaurant"><OperatingHours /></RequirePermission>} />
        <Route path="menu" element={<Menu />} />
        <Route path="tables" element={<Tables />} />
        <Route path="reservations" element={<Reservations />} />
        <Route path="orders" element={<Orders />} />
        <Route path="orders/:orderId" element={<OrderDetail />} />
        <Route path="payments" element={<RequirePermission permission="viewPayments"><Payments /></RequirePermission>} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="inventory/:itemId" element={<InventoryItemPage />} />
        <Route path="team" element={<RequirePermission permission="viewMembers"><Team /></RequirePermission>} />
        <Route path="roles" element={<Roles />} />
        <Route path="reports" element={<RequirePermission permission="viewReports"><Reports /></RequirePermission>} />
        <Route path="analytics" element={<RequirePermission permission="viewReports"><Analytics /></RequirePermission>} />
        <Route path="audit" element={<RequirePermission permission="viewAudit"><Audit /></RequirePermission>} />
        <Route path="settings" element={<RequirePermission permission="viewRestaurant"><RestaurantSettings /></RequirePermission>} />
        <Route path="account" element={<AccountSettings />} />
        <Route path="security" element={<SecuritySettings />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>
    </Routes>
  )
}
