import { useMemo } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { useData } from '../../data/store'
import { useI18n } from '../../i18n/I18nProvider'
import '../business/business.css'
import Overview from './pages/Overview'
import { RestaurantDetail, Restaurants } from './pages/Restaurants'
import Users from './pages/Users'
import Messages from './pages/Messages'
import Reviews from './pages/Reviews'
import { Memberships, PlatformRoles } from './pages/Access'
import { FinancialReports, Transactions } from './pages/Finance'
import PlatformAnalytics from './pages/PlatformAnalytics'
import { AuditLogs, SecurityEvents, SystemHealth } from './pages/Monitoring'
import { PlatformSettings, SystemPreferences } from './pages/PlatformSettings'

export default function AdminRoutes() {
  const { db, version } = useData()
  const { t } = useI18n()

  const { groups, notifications } = useMemo(() => {
    const pending = db.restaurants.filter((r) => r.review_state === 'pending_review')
    const openSecurity = db.security.filter((e) => !e.resolved)
    const unreadMessages = (db.messages ?? []).filter((m) => m.status === 'new')
    return {
      groups: [
        {
          label: t('admin.groups.platform'),
          items: [
            { to: '/admin', label: t('admin.nav.overview'), icon: 'dashboard', end: true },
            { to: '/admin/messages', label: t('admin.nav.messages'), icon: 'mail', count: unreadMessages.length },
            { to: '/admin/restaurants', label: t('admin.nav.restaurants'), icon: 'store', count: pending.length },
            { to: '/admin/reviews', label: t('admin.nav.reviews'), icon: 'star' },
            { to: '/admin/businesses', label: t('admin.nav.businesses'), icon: 'building' },
            { to: '/admin/customers', label: t('admin.nav.customers'), icon: 'users' },
            { to: '/admin/administrators', label: t('admin.nav.administrators'), icon: 'shield' },
          ],
        },
        {
          label: t('admin.groups.access'),
          items: [
            { to: '/admin/memberships', label: t('admin.nav.memberships'), icon: 'layers' },
            { to: '/admin/roles', label: t('admin.nav.roles'), icon: 'key' },
            { to: '/admin/permissions', label: t('admin.nav.permissions'), icon: 'lock' },
          ],
        },
        {
          label: t('admin.groups.finance'),
          items: [
            { to: '/admin/transactions', label: t('admin.nav.transactions'), icon: 'card' },
            { to: '/admin/financial-reports', label: t('admin.nav.financialReports'), icon: 'chart' },
          ],
        },
        {
          label: t('admin.groups.monitoring'),
          items: [
            { to: '/admin/analytics', label: t('admin.nav.analytics'), icon: 'trend' },
            { to: '/admin/audit', label: t('admin.nav.audit'), icon: 'history' },
            { to: '/admin/security', label: t('admin.nav.security'), icon: 'alert', count: openSecurity.length },
            { to: '/admin/health', label: t('admin.nav.health'), icon: 'server' },
          ],
        },
        {
          label: t('admin.groups.configuration'),
          items: [
            { to: '/admin/settings', label: t('admin.nav.settings'), icon: 'settings' },
            { to: '/admin/preferences', label: t('admin.nav.preferences'), icon: 'monitor' },
          ],
        },
      ],
      notifications: [
        ...openSecurity.map((e) => ({ id: `s${e.id}`, icon: 'alert', tone: e.severity === 'high' ? 'danger' : 'warning', title: e.summary, body: `${e.severity} severity · ${e.ip_address}`, to: '/admin/security', at: e.created_at })),
        ...unreadMessages.map((m) => ({ id: `m${m.id}`, icon: 'mail', tone: 'info', title: `New message from ${m.name}`, body: m.subject || m.message.slice(0, 80), to: '/admin/messages', at: m.created_at })),
        ...pending.map((r) => ({ id: `r${r.id}`, icon: 'store', tone: 'info', title: `${r.name} is waiting for review`, body: r.address, to: `/admin/restaurants/${r.id}`, at: r.created_at })),
      ],
    }
  }, [db, version, t]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Routes>
      <Route
        element={
          <AppShell
            variant="admin"
            groups={groups}
            notifications={notifications}
            sidebarTop={
              <div className="row" style={{ padding: '4px 8px' }}>
                <span className="admin-banner">{t('admin.badge')}</span>
              </div>
            }
            accountLinks={[{ label: t('admin.nav.preferences'), icon: 'monitor', to: '/admin/preferences' }]}
          />
        }
      >
        <Route index element={<Overview />} />
        <Route path="messages" element={<Messages />} />
        <Route path="restaurants" element={<Restaurants />} />
        <Route path="restaurants/:restaurantId" element={<RestaurantDetail />} />
        <Route path="reviews" element={<Reviews />} />
        <Route path="businesses" element={<Users key="business" kind="business" />} />
        <Route path="customers" element={<Users key="customer" kind="customer" />} />
        <Route path="administrators" element={<Users key="admin" kind="admin" />} />
        <Route path="memberships" element={<Memberships />} />
        <Route path="roles" element={<PlatformRoles key="roles" tab="roles" />} />
        <Route path="permissions" element={<PlatformRoles key="permissions" tab="permissions" />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="financial-reports" element={<FinancialReports />} />
        <Route path="analytics" element={<PlatformAnalytics />} />
        <Route path="audit" element={<AuditLogs />} />
        <Route path="security" element={<SecurityEvents />} />
        <Route path="health" element={<SystemHealth />} />
        <Route path="settings" element={<PlatformSettings />} />
        <Route path="preferences" element={<SystemPreferences />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  )
}
