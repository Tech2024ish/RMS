import { useMemo } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from '../../components/layout/AppShell'
import { useData } from '../../data/store'
import '../business/business.css'
import Overview from './pages/Overview'
import { RestaurantDetail, Restaurants } from './pages/Restaurants'
import Users from './pages/Users'
import { Memberships, PlatformRoles } from './pages/Access'
import { FinancialReports, Transactions } from './pages/Finance'
import PlatformAnalytics from './pages/PlatformAnalytics'
import { AuditLogs, SecurityEvents, SystemHealth } from './pages/Monitoring'
import { PlatformSettings, SystemPreferences } from './pages/PlatformSettings'

export default function AdminRoutes() {
  const { db, version } = useData()

  const { groups, notifications } = useMemo(() => {
    const pending = db.restaurants.filter((r) => r.review_state === 'pending_review')
    const openSecurity = db.security.filter((e) => !e.resolved)
    return {
      groups: [
        {
          label: 'Platform',
          items: [
            { to: '/admin', label: 'Overview', icon: 'dashboard', end: true },
            { to: '/admin/restaurants', label: 'Restaurants', icon: 'store', count: pending.length },
            { to: '/admin/businesses', label: 'Business accounts', icon: 'building' },
            { to: '/admin/customers', label: 'Customers', icon: 'users' },
            { to: '/admin/administrators', label: 'Administrators', icon: 'shield' },
          ],
        },
        {
          label: 'Access control',
          items: [
            { to: '/admin/memberships', label: 'Memberships', icon: 'layers' },
            { to: '/admin/roles', label: 'Roles', icon: 'key' },
            { to: '/admin/permissions', label: 'Permissions', icon: 'lock' },
          ],
        },
        {
          label: 'Finance',
          items: [
            { to: '/admin/transactions', label: 'Transactions', icon: 'card' },
            { to: '/admin/financial-reports', label: 'Financial reports', icon: 'chart' },
          ],
        },
        {
          label: 'Monitoring',
          items: [
            { to: '/admin/analytics', label: 'Analytics', icon: 'trend' },
            { to: '/admin/audit', label: 'Audit logs', icon: 'history' },
            { to: '/admin/security', label: 'Security events', icon: 'alert', count: openSecurity.length },
            { to: '/admin/health', label: 'System health', icon: 'server' },
          ],
        },
        {
          label: 'Configuration',
          items: [
            { to: '/admin/settings', label: 'Platform settings', icon: 'settings' },
            { to: '/admin/preferences', label: 'System preferences', icon: 'monitor' },
          ],
        },
      ],
      notifications: [
        ...openSecurity.map((e) => ({ id: `s${e.id}`, icon: 'alert', tone: e.severity === 'high' ? 'danger' : 'warning', title: e.summary, body: `${e.severity} severity · ${e.ip_address}`, to: '/admin/security', at: e.created_at })),
        ...pending.map((r) => ({ id: `r${r.id}`, icon: 'store', tone: 'info', title: `${r.name} is waiting for review`, body: r.address, to: `/admin/restaurants/${r.id}`, at: r.created_at })),
      ],
    }
  }, [db, version]) // eslint-disable-line react-hooks/exhaustive-deps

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
                <span className="admin-banner">Platform admin</span>
              </div>
            }
            accountLinks={[{ label: 'System preferences', icon: 'monitor', to: '/admin/preferences' }]}
          />
        }
      >
        <Route index element={<Overview />} />
        <Route path="restaurants" element={<Restaurants />} />
        <Route path="restaurants/:restaurantId" element={<RestaurantDetail />} />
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
