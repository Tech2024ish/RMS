import { useMemo, useState } from 'react'
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { Alert, Button, DropdownMenu, EmptyState, ButtonLink, Icon, PageLoader, PreferenceControls, statusLabel } from '../../components/ui'
import { Logo } from '../../components/brand/Logo'
import { useWorkspace } from '../../context/AppContexts'
import { useI18n } from '../../i18n/I18nProvider'
import { useData } from '../../data/store'
import { inventoryFor, ordersFor } from '../../data/selectors'
import { initials, today } from '../../utils/format'
import { rich } from '../../i18n/rich'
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
  const { t } = useI18n()
  if (allowed(permission)) return children
  return (
    <EmptyState
      icon="lock"
      title={t('business.denied.title')}
      body={t('business.denied.body', { role: statusLabel(role) })}
      action={<ButtonLink to="/app" icon="dashboard">{t('business.denied.cta')}</ButtonLink>}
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
        <Link to="/" aria-label={t('common.website')}>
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
        <p className="eyebrow">{user?.first_name ? t('business.waiting.welcomeName', { name: user.first_name }) : t('business.waiting.welcome')}</p>
        <h1 className="auth__title" style={{ marginTop: 8 }}>{t('business.waiting.title')}</h1>
        <div className="waiting__grid">
          <section className="card waiting__card">
            <span className="choice--path__icon"><Icon name="users" size={22} style={{ color: 'var(--color-primary)' }} /></span>
            <h2 className="card__title">{t('business.waiting.joinTitle')}</h2>
            <p className="text-sm text-muted">{rich(t('business.waiting.joinBody', { team: t('business.nav.team') }), { b: (text) => <strong>{text}</strong> })}</p>
            <div className="waiting__email">
              <span className="truncate strong">{user?.email}</span>
              <Button variant="secondary" size="sm" icon={copied ? 'check' : 'copy'} onClick={copy}>
                {copied ? t('common.copied') : t('common.copy')}
              </Button>
            </div>
            <Button variant="ghost" size="sm" icon="refresh" onClick={() => window.location.reload()}>
              {t('business.waiting.checkAgain')}
            </Button>
          </section>
          <section className="card waiting__card">
            <span className="choice--path__icon"><Icon name="crown" size={22} style={{ color: 'var(--color-primary)' }} /></span>
            <h2 className="card__title">{t('business.waiting.openTitle')}</h2>
            <p className="text-sm text-muted">{t('business.waiting.openBody')}</p>
            <ButtonLink to="/business/onboarding" icon="plus" style={{ marginTop: 'auto' }}>
              {t('business.waiting.openCta')}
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
            <span className="workspace-switcher__role">{statusLabel(role)}</span>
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

/** Shows API load problems for the selected restaurant above every page. */
function LoadProblems() {
  const { status, reload } = useWorkspace()
  const { t } = useI18n()
  const problems = Object.entries(status.errors ?? {})
  if (!problems.length) return null
  // Keys are the data sets in remote.js loadRestaurant (tables, menu, orders, members…).
  const area = (key) => t(`business.nav.${key === 'members' ? 'team' : key}`)
  return (
    <div style={{ marginBottom: 16 }}>
      <Alert tone="danger" title={t('business.loadProblems')}>
        {problems.map(([key, message]) => `${area(key)}: ${message}`).join(' · ')}{' '}
        <Button variant="ghost" size="sm" icon="refresh" onClick={() => reload()}>
          {t('ui.retry')}
        </Button>
      </Alert>
    </div>
  )
}

function Page({ children }) {
  const { status } = useWorkspace()
  const { t } = useI18n()
  if (!status.loaded) return <PageLoader label={t('business.loading')} />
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
  const { t } = useI18n()

  const { groups, notifications } = useMemo(() => {
    if (!rid) return { groups: [], notifications: [] }
    const activeOrders = ordersFor(db, rid).filter((o) => ['pending', 'confirmed', 'preparing', 'ready'].includes(o.status))
    const pendingReservations = db.reservations.filter((r) => r.restaurant_id === rid && r.status === 'pending' && r.reservation_date >= today())
    const lowStock = inventoryFor(db, rid).filter((i) => i.status === 'low' || i.status === 'out')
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
  }, [db, version, rid, allowed, t]) // eslint-disable-line react-hooks/exhaustive-deps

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
