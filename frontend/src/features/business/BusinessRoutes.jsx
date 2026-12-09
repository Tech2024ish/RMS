import { useMemo, useState } from 'react'
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { Alert, Button, DropdownMenu, EmptyState, ButtonLink, Icon, PageLoader } from '../../components/ui'
import { Logo } from '../../components/brand/Logo'
import { useWorkspace } from '../../context/AppContexts'
import { useData } from '../../data/store'
import { inventoryFor, ordersFor } from '../../data/selectors'
import { humanize, initials, today } from '../../utils/format'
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
        <Button
          variant="ghost"
          size="sm"
          icon="logout"
          onClick={() => {
            actions.logout()
            navigate('/business/sign-in')
          }}
        >
          Sign out
        </Button>
      </header>
      <main id="main" className="waiting__main container">
        <p className="eyebrow">Welcome{user?.first_name ? `, ${user.first_name}` : ''}</p>
        <h1 className="auth__title" style={{ marginTop: 8 }}>You are not part of a restaurant yet</h1>
        <div className="waiting__grid">
          <section className="card waiting__card">
            <span className="choice--path__icon"><Icon name="users" size={22} style={{ color: 'var(--color-primary)' }} /></span>
            <h2 className="card__title">Joining as a manager or staff?</h2>
            <p className="text-sm text-muted">Send this email to your restaurant owner. They add you from <strong>Staff &amp; members</strong> and choose your role. Then sign in again.</p>
            <div className="waiting__email">
              <span className="truncate strong">{user?.email}</span>
              <Button variant="secondary" size="sm" icon={copied ? 'check' : 'copy'} onClick={copy}>
                {copied ? 'Copied' : 'Copy'}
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
  if (!restaurant) return null
  return (
    <DropdownMenu
      align="left"
      trigger={(props) => (
        <button type="button" className="workspace-switcher" onClick={props.toggle} aria-expanded={props['aria-expanded']} aria-haspopup="menu" aria-label="Switch restaurant">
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
        { heading: 'Your restaurants' },
        ...restaurants.map((r) => ({ label: r.name, icon: r.id === restaurant.id ? 'check' : 'store', onClick: () => switchTo(r.id) })),
        { divider: true },
        { label: 'Add a restaurant', icon: 'plus', onClick: () => navigate('/business/onboarding') },
      ]}
    />
  )
}

/** Shows API load problems for the selected restaurant above every page. */
function LoadProblems() {
  const { status, reload } = useWorkspace()
  const problems = Object.entries(status.errors ?? {})
  if (!problems.length) return null
  return (
    <div style={{ marginBottom: 16 }}>
      <Alert tone="danger" title="Some data could not be loaded from the server">
        {problems.map(([key, message]) => `${humanize(key)}: ${message}`).join(' · ')}{' '}
        <Button variant="ghost" size="sm" icon="refresh" onClick={() => reload()}>
          Retry
        </Button>
      </Alert>
    </div>
  )
}

function Page({ children }) {
  const { status } = useWorkspace()
  if (!status.loaded) return <PageLoader label="Loading restaurant data" />
  return (
    <>
      <LoadProblems />
      {children}
    </>
  )
}

export default function BusinessRoutes() {
  const { db, version } = useData()
  const { rid, restaurant, allowed } = useWorkspace()

  const { groups, notifications } = useMemo(() => {
    if (!rid) return { groups: [], notifications: [] }
    const activeOrders = ordersFor(db, rid).filter((o) => ['pending', 'confirmed', 'preparing', 'ready'].includes(o.status))
    const pendingReservations = db.reservations.filter((r) => r.restaurant_id === rid && r.status === 'pending' && r.reservation_date >= today())
    const lowStock = inventoryFor(db, rid).filter((i) => i.status === 'low' || i.status === 'out')
    // Order follows the frontend spec (section 4.1); visibility follows config/permissions.js.
    const navGroups = [
      { label: 'Overview', items: [{ to: '/app', label: 'Dashboard', icon: 'dashboard', end: true }] },
      {
        label: 'Operations',
        items: [
          { to: '/app/orders', label: 'Orders', icon: 'receipt', count: activeOrders.length },
          { to: '/app/reservations', label: 'Reservations', icon: 'calendar', count: pendingReservations.length },
          { to: '/app/tables', label: 'Tables', icon: 'table' },
          { to: '/app/menu', label: 'Menu', icon: 'book' },
        ],
      },
      {
        label: 'Stock & payments',
        items: [
          { to: '/app/inventory', label: 'Inventory', icon: 'package', count: lowStock.length },
          allowed('viewPayments') && { to: '/app/payments', label: 'Payments', icon: 'card' },
        ],
      },
      {
        label: 'Insights',
        items: [
          allowed('viewReports') && { to: '/app/reports', label: 'Reports', icon: 'chart' },
          allowed('viewReports') && { to: '/app/analytics', label: 'Analytics', icon: 'trend' },
          allowed('viewAudit') && { to: '/app/audit', label: 'Audit history', icon: 'history' },
        ],
      },
      {
        label: 'Team',
        items: [
          allowed('viewMembers') && { to: '/app/team', label: 'Staff & members', icon: 'users' },
          { to: '/app/roles', label: 'Roles & permissions', icon: 'shield' },
        ],
      },
      {
        label: 'Settings',
        items: [
          allowed('viewRestaurant') && { to: '/app/restaurant', label: 'Restaurant profile', icon: 'store' },
          allowed('viewRestaurant') && { to: '/app/hours', label: 'Operating hours', icon: 'clock' },
          allowed('viewRestaurant') && { to: '/app/settings', label: 'Restaurant settings', icon: 'settings' },
          { to: '/app/account', label: 'Account', icon: 'user' },
          { to: '/app/security', label: 'Security', icon: 'lock' },
        ],
      },
    ]
      .map((g) => ({ ...g, items: g.items.filter(Boolean) }))
      .filter((g) => g.items.length)
    const notes = [
      ...activeOrders
        .filter((o) => o.status === 'pending')
        .slice(0, 3)
        .map((o) => ({ id: `o${o.id}`, icon: 'receipt', tone: 'warning', title: `Order #${o.id} is waiting`, body: 'Confirm it so the kitchen can start.', to: `/app/orders/${o.id}`, at: o.created_at })),
      ...pendingReservations.slice(0, 3).map((r) => ({ id: `r${r.id}`, icon: 'calendar', tone: 'info', title: 'Reservation awaiting confirmation', body: `Party of ${r.party_size} on ${r.reservation_date}`, to: '/app/reservations', at: r.created_at })),
      ...lowStock.slice(0, 3).map((i) => ({ id: `i${i.id}`, icon: 'package', tone: 'danger', title: `${i.name} is ${i.status === 'out' ? 'out of stock' : 'running low'}`, body: 'Record a delivery or adjust the count.', to: `/app/inventory/${i.id}` })),
    ]
    return { groups: navGroups, notifications: notes }
  }, [db, version, rid, allowed]) // eslint-disable-line react-hooks/exhaustive-deps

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
              { label: 'Account settings', icon: 'user', to: '/app/account' },
              { label: 'Security', icon: 'lock', to: '/app/security' },
            ]}
          />
        }
      >
        <Route index element={<Page><Overview /></Page>} />
        <Route path="restaurant" element={<Page><RequirePermission permission="viewRestaurant"><RestaurantProfile /></RequirePermission></Page>} />
        <Route path="hours" element={<Page><RequirePermission permission="viewRestaurant"><OperatingHours /></RequirePermission></Page>} />
        <Route path="menu" element={<Page><Menu /></Page>} />
        <Route path="tables" element={<Page><Tables /></Page>} />
        <Route path="reservations" element={<Page><Reservations /></Page>} />
        <Route path="orders" element={<Page><Orders /></Page>} />
        <Route path="orders/:orderId" element={<Page><OrderDetail /></Page>} />
        <Route path="payments" element={<Page><RequirePermission permission="viewPayments"><Payments /></RequirePermission></Page>} />
        <Route path="inventory" element={<Page><Inventory /></Page>} />
        <Route path="inventory/:itemId" element={<Page><InventoryItemPage /></Page>} />
        <Route path="team" element={<Page><RequirePermission permission="viewMembers"><Team /></RequirePermission></Page>} />
        <Route path="roles" element={<Page><Roles /></Page>} />
        <Route path="reports" element={<Page><RequirePermission permission="viewReports"><Reports /></RequirePermission></Page>} />
        <Route path="analytics" element={<Page><RequirePermission permission="viewReports"><Analytics /></RequirePermission></Page>} />
        <Route path="audit" element={<Page><RequirePermission permission="viewAudit"><Audit /></RequirePermission></Page>} />
        <Route path="settings" element={<Page><RequirePermission permission="viewRestaurant"><RestaurantSettings /></RequirePermission></Page>} />
        <Route path="account" element={<Page><AccountSettings /></Page>} />
        <Route path="security" element={<Page><SecuritySettings /></Page>} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>
    </Routes>
  )
}
