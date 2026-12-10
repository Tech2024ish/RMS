import { useMemo, useState } from 'react'
import {
  Alert,
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  Drawer,
  PageHeader,
  Pagination,
  SearchInput,
  SegmentedControl,
  StatCard,
  StatusBadge,
  usePagination,
  useToast,
} from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { downloadCsv } from '../../../utils/csv'
import { formatDate, formatMoney, formatRelative, fullName } from '../../../utils/format'
import { DAY_MS, useNow } from '../../../utils/useNow'
import { useT } from '../../../i18n/I18nProvider'
import { statusLabel } from '../../../components/ui'

// Page copy per account kind lives under admin.users.kinds.<kind>.

export default function Users({ kind }) {
  const { db, version, user: me, actions } = useData()
  const { t, k } = useT('admin.users')
  const toast = useToast()
  const now = useNow()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [selected, setSelected] = useState(null)
  const [toggling, setToggling] = useState(null)

  const users = useMemo(
    () =>
      db.users
        .filter((u) => u.kind === kind)
        .map((u) => ({
          ...u,
          memberships: db.memberships.filter((m) => m.user_id === u.id),
          orders: db.orders.filter((o) => o.customer_id === u.id),
        }))
        .sort((a, b) => b.date_joined.localeCompare(a.date_joined)),
    [db, version, kind], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const visible = users.filter((u) => (status === 'all' || (status === 'active') === u.is_active) && `${fullName(u)} ${u.email}`.toLowerCase().includes(query.toLowerCase()))
  const pager = usePagination(visible, 12)
  const user = selected && users.find((u) => u.id === selected)
  const copy = { title: k(`kinds.${kind}.title`), description: k(`kinds.${kind}.description`) }

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button variant="secondary" icon="download" onClick={() => downloadCsv(visible.map((u) => ({ id: u.id, email: u.email, name: fullName(u), active: u.is_active, joined: u.date_joined, last_login: u.last_login })), `${kind}-accounts`)}>
            {t('business.payments.exportCsv')}
          </Button>
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={t('admin.restaurants.total')} icon="users" value={users.length} />
        <StatCard label={statusLabel('active')} icon="checkCircle" value={users.filter((u) => u.is_active).length} />
        <StatCard label={statusLabel('deactivated')} icon="ban" value={users.filter((u) => !u.is_active).length} />
        <StatCard label={k('joined30')} icon="sparkles" value={users.filter((u) => now - new Date(u.date_joined) < 30 * DAY_MS).length} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label={k('col.status')}
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: t('ui.all') },
              { value: 'active', label: statusLabel('active') },
              { value: 'inactive', label: statusLabel('deactivated') },
            ]}
          />
        </div>
        <DataTable
          caption={copy.title}
          rows={pager.slice}
          onRowClick={(u) => setSelected(u.id)}
          columns={[
            {
              key: 'name',
              header: k('col.user'),
              primary: true,
              render: (u) => (
                <span className="row">
                  <Avatar name={fullName(u)} size={32} />
                  <span>
                    <span className="strong" style={{ display: 'block' }}>{fullName(u)}</span>
                    <span className="text-xs text-subtle">{u.email}</span>
                  </span>
                </span>
              ),
            },
            { key: 'status', header: k('col.status'), render: (u) => <StatusBadge status={u.is_active ? 'active' : 'deactivated'} /> },
            kind === 'business'
              ? { key: 'restaurants', header: t('admin.nav.restaurants'), align: 'right', render: (u) => u.memberships.length }
              : kind === 'customer'
                ? { key: 'orders', header: t('business.nav.orders'), align: 'right', render: (u) => u.orders.length }
                : { key: 'role', header: t('business.team.col.role'), render: () => k('platformAdmin') },
            { key: 'last', header: t('business.team.lastSignIn'), render: (u) => (u.last_login ? formatRelative(u.last_login) : t('business.inventory.never')) },
            { key: 'joined', header: k('col.joined'), mobile: false, render: (u) => formatDate(u.date_joined) },
          ]}
        />
        <Pagination {...pager} />
      </Card>

      <Drawer
        open={Boolean(user)}
        onClose={() => setSelected(null)}
        title={user ? fullName(user) : ''}
        description={user?.email}
        footer={
          user &&
          user.id !== me.id && (
            <Button variant={user.is_active ? 'destructive' : 'primary'} onClick={() => setToggling(user)}>
              {user.is_active ? k('deactivate') : k('reactivate')}
            </Button>
          )
        }
      >
        {user && (
          <div className="stack" style={{ '--gap': '24px' }}>
            <DetailList
              items={[
                [k('userId'), <span key="i" className="mono">{user.id}</span>],
                [k('accountType'), k(`kinds.${user.kind}.one`)],
                [k('col.status'), <StatusBadge key="s" status={user.is_active ? 'active' : 'deactivated'} />],
                [k('col.joined'), formatDate(user.date_joined)],
                [t('business.team.lastSignIn'), user.last_login ? formatRelative(user.last_login) : t('business.inventory.never')],
              ]}
            />
            {user.memberships.length > 0 && (
              <div>
                <h3 className="card__title" style={{ marginBottom: 8 }}>{k('memberships')}</h3>
                {user.memberships.map((m) => (
                  <div key={m.id} className="list-row">
                    <span className="spacer text-sm">{db.restaurants.find((r) => r.id === m.restaurant_id)?.name}</span>
                    <StatusBadge status={m.role} />
                  </div>
                ))}
              </div>
            )}
            {user.orders.length > 0 && (
              <DetailList
                items={[
                  [k('ordersPlaced'), user.orders.length],
                  [k('totalOrdered'), formatMoney(user.orders.reduce((s, o) => s + Number(o.total), 0))],
                ]}
              />
            )}
            {user.id === me.id && <Alert tone="info">{k('yourAccount')}</Alert>}
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={Boolean(toggling)}
        tone={toggling?.is_active ? 'danger' : 'warning'}
        onClose={() => setToggling(null)}
        onConfirm={() => {
          attempt(() => actions.setUserActive(toggling.id, !toggling.is_active), { toast, success: toggling.is_active ? k('deactivated') : k('reactivated') })
          setToggling(null)
        }}
        title={toggling?.is_active ? k('deactivateTitle', { name: fullName(toggling) }) : k('reactivateTitle', { name: toggling ? fullName(toggling) : '' })}
        body={toggling?.is_active ? k('deactivateBody') : k('reactivateBody')}
        confirmLabel={toggling?.is_active ? k('deactivateConfirm') : k('reactivateConfirm')}
      />
    </>
  )
}
