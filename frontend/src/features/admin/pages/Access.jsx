import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, DataTable, Icon, PageHeader, Pagination, SearchInput, SegmentedControl, StatCard, StatusBadge, Tabs, usePagination } from '../../../components/ui'
import { useData } from '../../../data/store'
import { formatDate, fullName, humanize } from '../../../utils/format'
import { PermissionMatrix } from '../../business/pages/Roles'

export function Memberships() {
  const { db, version } = useData()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const rows = useMemo(
    () =>
      db.memberships
        .map((m) => ({ ...m, user: db.users.find((u) => u.id === m.user_id), restaurant: db.restaurants.find((r) => r.id === m.restaurant_id) }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [db, version], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const visible = rows.filter((m) => (role === 'all' || m.role === role) && `${m.email} ${m.restaurant?.name}`.toLowerCase().includes(query.toLowerCase()))
  const pager = usePagination(visible, 15)
  const changes = db.audit.filter((e) => e.resource_type === 'restaurant_membership').slice(0, 6)

  return (
    <>
      <PageHeader title="Memberships" description="Who belongs to which restaurant, and in what role." />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Memberships" icon="layers" value={rows.length} />
        <StatCard label="Owners" icon="key" value={rows.filter((m) => m.role === 'owner').length} />
        <StatCard label="Managers" icon="shield" value={rows.filter((m) => m.role === 'manager').length} />
        <StatCard label="Staff" icon="user" value={rows.filter((m) => m.role === 'staff').length} />
      </div>
      <div className="dash-grid">
        <Card flush>
          <div className="toolbar">
            <SearchInput label="Search member or restaurant" value={query} onChange={(e) => setQuery(e.target.value)} />
            <SegmentedControl
              label="Role"
              value={role}
              onChange={setRole}
              options={[
                { value: 'all', label: 'All' },
                { value: 'owner', label: 'Owners' },
                { value: 'manager', label: 'Managers' },
                { value: 'staff', label: 'Staff' },
              ]}
            />
          </div>
          <DataTable
            caption="Memberships"
            rows={pager.slice}
            onRowClick={(m) => navigate(`/admin/restaurants/${m.restaurant_id}`)}
            columns={[
              { key: 'member', header: 'Member', primary: true, render: (m) => <span><span className="strong" style={{ display: 'block' }}>{fullName(m.user)}</span><span className="text-xs text-subtle">{m.email}</span></span> },
              { key: 'restaurant', header: 'Restaurant', render: (m) => m.restaurant?.name },
              { key: 'role', header: 'Role', render: (m) => <StatusBadge status={m.role} /> },
              { key: 'status', header: 'Status', render: (m) => <StatusBadge status={m.user?.is_active ? 'active' : 'deactivated'} /> },
              { key: 'since', header: 'Since', mobile: false, render: (m) => formatDate(m.created_at) },
            ]}
          />
          <Pagination {...pager} />
        </Card>
        <Card title="Access history" subtitle="Recent membership changes">
          {changes.map((e) => (
            <div key={e.id} className="list-row" style={{ alignItems: 'flex-start' }}>
              <span className="stat__icon">
                <Icon name="layers" />
              </span>
              <div className="spacer">
                <p className="text-sm">
                  <span className="strong">{fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })}</span> {humanize(e.action).toLowerCase()}
                </p>
                <p className="list-row__meta">
                  {db.restaurants.find((r) => r.id === e.restaurant_id)?.name} · {formatDate(e.created_at)}
                </p>
              </div>
            </div>
          ))}
        </Card>
      </div>
    </>
  )
}

const PLATFORM_PERMISSIONS = [
  ['View platform overview and analytics', true, true],
  ['Review and approve restaurant registrations', true, true],
  ['Suspend and reinstate restaurants', true, false],
  ['Deactivate and reactivate user accounts', true, false],
  ['View transactions and financial reports', true, true],
  ['Export platform data (CSV)', true, true],
  ['Read audit logs and security events', true, true],
  ['Resolve security events', true, false],
  ['Change platform settings', true, false],
  ['Issue administrator accounts', true, false],
]

export function PlatformRoles({ tab: initial }) {
  const [tab, setTab] = useState(initial)
  const navigate = useNavigate()
  const change = (t) => {
    setTab(t)
    navigate(t === 'roles' ? '/admin/roles' : '/admin/permissions', { replace: true })
  }
  return (
    <>
      <PageHeader title="Roles & permissions" description="Restaurant roles are fixed platform-wide; platform roles govern this console." />
      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label="Access model"
            value={tab}
            onChange={change}
            tabs={[
              { value: 'roles', label: 'Restaurant roles' },
              { value: 'permissions', label: 'Platform permissions' },
            ]}
          />
        </div>
        <div style={{ padding: 20 }}>
          {tab === 'roles' ? (
            <>
              <p className="text-sm text-muted" style={{ marginBottom: 16 }}>Every restaurant uses these three roles. Owners assign them from their Staff & members page.</p>
              <PermissionMatrix />
            </>
          ) : (
            <div className="table-wrap">
              <table className="table matrix">
                <caption className="sr-only">Platform permissions</caption>
                <thead>
                  <tr>
                    <th scope="col">Permission</th>
                    <th scope="col">Super administrator</th>
                    <th scope="col">Support administrator</th>
                  </tr>
                </thead>
                <tbody>
                  {PLATFORM_PERMISSIONS.map(([label, ...allowed]) => (
                    <tr key={label}>
                      <td>{label}</td>
                      {allowed.map((yes, i) => (
                        <td key={i}>{yes ? <Icon name="check" className="check-yes" label="Allowed" style={{ margin: '0 auto' }} /> : <Icon name="minus" className="check-no" label="Not allowed" style={{ margin: '0 auto' }} />}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </>
  )
}
