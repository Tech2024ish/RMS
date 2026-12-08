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
import { formatDate, formatMoney, formatRelative, fullName, humanize } from '../../../utils/format'
import { DAY_MS, useNow } from '../../../utils/useNow'

const COPY = {
  customer: { title: 'Customers', description: 'Guests who discover, book and order through RMS.' },
  business: { title: 'Business accounts', description: 'Owners, managers and staff who operate restaurants.' },
  admin: { title: 'Administrators', description: 'RMS staff with platform administration access. Accounts are issued internally.' },
}

export default function Users({ kind }) {
  const { db, version, user: me, actions } = useData()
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
  const copy = COPY[kind]

  return (
    <>
      <PageHeader
        title={copy.title}
        description={copy.description}
        actions={
          <Button variant="secondary" icon="download" onClick={() => downloadCsv(visible.map((u) => ({ id: u.id, email: u.email, name: fullName(u), active: u.is_active, joined: u.date_joined, last_login: u.last_login })), copy.title.toLowerCase().replace(/ /g, '-'))}>
            Export CSV
          </Button>
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Total" icon="users" value={users.length} />
        <StatCard label="Active" icon="checkCircle" value={users.filter((u) => u.is_active).length} />
        <StatCard label="Deactivated" icon="ban" value={users.filter((u) => !u.is_active).length} />
        <StatCard label="Joined · 30 days" icon="sparkles" value={users.filter((u) => now - new Date(u.date_joined) < 30 * DAY_MS).length} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SearchInput label="Search by name or email" value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: 'All' },
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Deactivated' },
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
              header: 'User',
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
            { key: 'status', header: 'Status', render: (u) => <StatusBadge status={u.is_active ? 'active' : 'deactivated'} /> },
            kind === 'business'
              ? { key: 'restaurants', header: 'Restaurants', align: 'right', render: (u) => u.memberships.length }
              : kind === 'customer'
                ? { key: 'orders', header: 'Orders', align: 'right', render: (u) => u.orders.length }
                : { key: 'role', header: 'Role', render: () => 'Platform administrator' },
            { key: 'last', header: 'Last sign-in', render: (u) => (u.last_login ? formatRelative(u.last_login) : 'Never') },
            { key: 'joined', header: 'Joined', mobile: false, render: (u) => formatDate(u.date_joined) },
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
              {user.is_active ? 'Deactivate account' : 'Reactivate account'}
            </Button>
          )
        }
      >
        {user && (
          <div className="stack" style={{ '--gap': '24px' }}>
            <DetailList
              items={[
                ['User ID', <span key="i" className="mono">{user.id}</span>],
                ['Account type', humanize(user.kind)],
                ['Status', <StatusBadge key="s" status={user.is_active ? 'active' : 'deactivated'} />],
                ['Joined', formatDate(user.date_joined)],
                ['Last sign-in', user.last_login ? formatRelative(user.last_login) : 'Never'],
              ]}
            />
            {user.memberships.length > 0 && (
              <div>
                <h3 className="card__title" style={{ marginBottom: 8 }}>Restaurant memberships</h3>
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
                  ['Orders placed', user.orders.length],
                  ['Total ordered', formatMoney(user.orders.reduce((s, o) => s + Number(o.total), 0))],
                ]}
              />
            )}
            {user.id === me.id && <Alert tone="info">This is your account. Another administrator must change its status.</Alert>}
          </div>
        )}
      </Drawer>
      <ConfirmDialog
        open={Boolean(toggling)}
        tone={toggling?.is_active ? 'danger' : 'warning'}
        onClose={() => setToggling(null)}
        onConfirm={() => {
          attempt(() => actions.setUserActive(toggling.id, !toggling.is_active), { toast, success: toggling.is_active ? 'Account deactivated' : 'Account reactivated' })
          setToggling(null)
        }}
        title={toggling?.is_active ? `Deactivate ${fullName(toggling)}?` : `Reactivate ${toggling ? fullName(toggling) : ''}?`}
        body={
          toggling?.is_active
            ? 'They are signed out everywhere and cannot sign in until reactivated. Their data, orders and audit history are kept. This action is recorded in the audit log.'
            : 'They will be able to sign in again with their existing password.'
        }
        confirmLabel={toggling?.is_active ? 'Deactivate' : 'Reactivate'}
      />
    </>
  )
}
