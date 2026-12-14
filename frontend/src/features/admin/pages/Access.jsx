import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Card, DataTable, Icon, PageHeader, Pagination, SearchInput, SegmentedControl, StatCard, StatusBadge, Tabs, usePagination } from '../../../components/ui'
import { useData } from '../../../data/store'
import { formatDate, fullName } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { codeLabel } from '../../../i18n/labels'
import { statusLabel } from '../../../components/ui'
import { PermissionMatrix } from '../../business/pages/Roles'
import { RemoveMemberButton } from '../components/PlatformControls'

export function Memberships() {
  const { db, version } = useData()
  const { t, k } = useT('admin.access')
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
      <PageHeader title={k('memberships')} description={k('membershipsDescription')} />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('memberships')} icon="layers" value={rows.length} />
        <StatCard label={k('owners')} icon="key" value={rows.filter((m) => m.role === 'owner').length} />
        <StatCard label={t('business.team.managers')} icon="shield" value={rows.filter((m) => m.role === 'manager').length} />
        <StatCard label={statusLabel('staff')} icon="user" value={rows.filter((m) => m.role === 'staff').length} />
      </div>
      <div className="dash-grid">
        <Card flush>
          <div className="toolbar">
            <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            <SegmentedControl
              label={t('business.team.col.role')}
              value={role}
              onChange={setRole}
              options={[
                { value: 'all', label: t('ui.all') },
                { value: 'owner', label: k('owners') },
                { value: 'manager', label: t('business.team.managers') },
                { value: 'staff', label: statusLabel('staff') },
              ]}
            />
          </div>
          <DataTable
            caption={k('memberships')}
            rows={pager.slice}
            onRowClick={(m) => navigate(`/admin/restaurants/${m.restaurant_id}`)}
            columns={[
              { key: 'member', header: t('business.team.col.member'), primary: true, render: (m) => <span><span className="strong" style={{ display: 'block' }}>{fullName(m.user)}</span><span className="text-xs text-subtle">{m.email}</span></span> },
              { key: 'restaurant', header: t('admin.restaurants.col.restaurant'), render: (m) => m.restaurant?.name },
              { key: 'role', header: t('business.team.col.role'), render: (m) => <StatusBadge status={m.role} /> },
              { key: 'status', header: t('business.team.col.status'), render: (m) => <StatusBadge status={m.user?.is_active ? 'active' : 'deactivated'} /> },
              { key: 'since', header: k('since'), mobile: false, render: (m) => formatDate(m.created_at) },
              { key: 'actions', header: <span className="sr-only">{t('admin.controls.actions')}</span>, align: 'right', render: (m) => <RemoveMemberButton membership={m} /> },
            ]}
          />
          <Pagination {...pager} />
        </Card>
        <Card title={k('history')} subtitle={k('historySubtitle')}>
          {changes.map((e) => (
            <div key={e.id} className="list-row" style={{ alignItems: 'flex-start' }}>
              <span className="stat__icon">
                <Icon name="layers" />
              </span>
              <div className="spacer">
                <p className="text-sm">
                  <span className="strong">{fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })}</span> · {codeLabel('audit', e.action)}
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

// Labels live under admin.access.perm.<key>.
const PLATFORM_PERMISSIONS = [
  ['overview', true, true],
  ['review', true, true],
  ['suspend', true, false],
  ['accounts', true, false],
  ['finance', true, true],
  ['export', true, true],
  ['audit', true, true],
  ['resolve', true, false],
  ['settings', true, false],
  ['admins', true, false],
]

export function PlatformRoles({ tab: initial }) {
  const [tab, setTab] = useState(initial)
  const { t, k } = useT('admin.access')
  const navigate = useNavigate()
  const change = (next) => {
    setTab(next)
    navigate(next === 'roles' ? '/admin/roles' : '/admin/permissions', { replace: true })
  }
  return (
    <>
      <PageHeader title={t('business.roles.title')} description={k('rolesDescription')} />
      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label={k('model')}
            value={tab}
            onChange={change}
            tabs={[
              { value: 'roles', label: k('restaurantRoles') },
              { value: 'permissions', label: k('platformPermissions') },
            ]}
          />
        </div>
        <div style={{ padding: 20 }}>
          {tab === 'roles' ? (
            <>
              <p className="text-sm text-muted" style={{ marginBottom: 16 }}>{k('rolesIntro')}</p>
              <PermissionMatrix />
            </>
          ) : (
            <div className="table-wrap">
              <table className="table matrix">
                <caption className="sr-only">{k('platformPermissions')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('business.roles.permission')}</th>
                    <th scope="col">{k('superAdmin')}</th>
                    <th scope="col">{k('supportAdmin')}</th>
                  </tr>
                </thead>
                <tbody>
                  {PLATFORM_PERMISSIONS.map(([key, ...allowed]) => (
                    <tr key={key}>
                      <td>{k(`perm.${key}`)}</td>
                      {allowed.map((yes, i) => (
                        <td key={i}>{yes ? <Icon name="check" className="check-yes" label={t('business.roles.allowed')} style={{ margin: '0 auto' }} /> : <Icon name="minus" className="check-no" label={t('business.roles.notAllowed')} style={{ margin: '0 auto' }} />}</td>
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
