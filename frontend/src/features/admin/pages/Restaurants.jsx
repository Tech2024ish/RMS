import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Alert,
  Avatar,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  EmptyState,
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
import { ordersInRange, performance } from '../../../data/selectors'
import { downloadCsv } from '../../../utils/csv'
import { addDays, formatDate, formatMoney, formatRelative, fullName, humanize, toISODate, today } from '../../../utils/format'

function stats(db, r) {
  const orders = ordersInRange(db, r.id, toISODate(addDays(new Date(), -29)), today())
  return { ...performance(db, orders), members: db.memberships.filter((m) => m.restaurant_id === r.id).length }
}

export function Restaurants() {
  const { db, version } = useData()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const state = params.get('state') ?? 'all'

  const rows = useMemo(
    () =>
      db.restaurants.map((r) => ({
        ...r,
        owner: db.users.find((u) => u.id === r.owner_id),
        ...stats(db, r),
      })),
    [db, version], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const visible = rows.filter((r) => (state === 'all' || r.review_state === state) && `${r.name} ${r.address} ${r.owner?.email}`.toLowerCase().includes(query.toLowerCase()))
  const pager = usePagination(visible, 12)
  const count = (s) => rows.filter((r) => r.review_state === s).length

  return (
    <>
      <PageHeader
        title="Restaurants"
        description="Every restaurant registered on the platform."
        actions={
          <Button variant="secondary" icon="download" onClick={() => downloadCsv(visible.map((r) => ({ id: r.id, name: r.name, owner: r.owner?.email, status: r.review_state, active: r.is_active, orders_30d: r.total_orders, gross_30d: r.gross_sales.toFixed(2), created: r.created_at })), 'restaurants')}>
            Export CSV
          </Button>
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Total" icon="store" value={rows.length} />
        <StatCard label="Approved" icon="checkCircle" value={count('approved')} />
        <StatCard label="Awaiting review" icon="clock" value={count('pending_review')} />
        <StatCard label="Suspended" icon="ban" value={count('suspended')} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SearchInput label="Search restaurants" value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label="Review status"
            value={state}
            onChange={(v) => setParams(v === 'all' ? {} : { state: v })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'pending_review', label: 'In review', count: count('pending_review') },
              { value: 'approved', label: 'Approved' },
              { value: 'suspended', label: 'Suspended' },
            ]}
          />
        </div>
        <DataTable
          caption="Restaurants"
          rows={pager.slice}
          onRowClick={(r) => navigate(`/admin/restaurants/${r.id}`)}
          empty={<EmptyState icon="store" title="No restaurants match" />}
          columns={[
            {
              key: 'name',
              header: 'Restaurant',
              primary: true,
              render: (r) => (
                <span>
                  <span className="strong" style={{ display: 'block' }}>{r.name}</span>
                  <span className="text-xs text-subtle">{r.address}</span>
                </span>
              ),
            },
            { key: 'owner', header: 'Owner', render: (r) => r.owner?.email },
            { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.review_state} /> },
            { key: 'active', header: 'Operating', mobile: false, render: (r) => <StatusBadge status={r.is_active ? 'active' : 'inactive'} /> },
            { key: 'orders', header: 'Orders · 30d', align: 'right', render: (r) => r.total_orders },
            { key: 'gross', header: 'Gross · 30d', align: 'right', render: (r) => formatMoney(r.gross_sales) },
            { key: 'created', header: 'Registered', mobile: false, render: (r) => formatDate(r.created_at) },
          ]}
        />
        <Pagination {...pager} />
      </Card>
    </>
  )
}

export function RestaurantDetail() {
  const { restaurantId } = useParams()
  const { db, actions } = useData()
  const toast = useToast()
  const [confirm, setConfirm] = useState(null)
  const r = db.restaurants.find((x) => x.id === Number(restaurantId))
  if (!r) return <EmptyState icon="store" title="Restaurant not found" action={<ButtonLink to="/admin/restaurants" variant="secondary">All restaurants</ButtonLink>} />
  const owner = db.users.find((u) => u.id === r.owner_id)
  const s = stats(db, r)
  const members = db.memberships.filter((m) => m.restaurant_id === r.id)
  const activity = db.audit.filter((e) => e.restaurant_id === r.id).slice(0, 8)

  const ACTIONS = {
    approve: { title: `Approve ${r.name}?`, body: 'The restaurant becomes visible to guests and can accept online bookings and orders. The owner is notified by email.', label: 'Approve restaurant', tone: 'primary', run: () => actions.setRestaurantReview(r.id, 'approved'), done: 'Restaurant approved' },
    suspend: { title: `Suspend ${r.name}?`, body: 'Guests can no longer find, book or order. The team keeps read-only access to their data. Use this for policy or payment violations, and record the reason in the audit log.', label: 'Suspend restaurant', tone: 'danger', run: () => actions.setRestaurantReview(r.id, 'suspended'), done: 'Restaurant suspended' },
    reinstate: { title: `Reinstate ${r.name}?`, body: 'The restaurant returns to approved status and becomes visible to guests again.', label: 'Reinstate', tone: 'primary', run: () => actions.setRestaurantReview(r.id, 'approved'), done: 'Restaurant reinstated' },
  }
  const act = ACTIONS[confirm]

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Restaurants', to: '/admin/restaurants' }, { label: r.name }]}
        title={r.name}
        description={r.address}
        actions={
          <>
            {r.review_state === 'pending_review' && (
              <>
                <Button variant="secondary" onClick={() => setConfirm('suspend')}>
                  Reject
                </Button>
                <Button icon="check" onClick={() => setConfirm('approve')}>
                  Approve
                </Button>
              </>
            )}
            {r.review_state === 'approved' && (
              <Button variant="destructive" icon="ban" onClick={() => setConfirm('suspend')}>
                Suspend
              </Button>
            )}
            {r.review_state === 'suspended' && <Button onClick={() => setConfirm('reinstate')}>Reinstate</Button>}
          </>
        }
      />
      {r.review_state === 'pending_review' && (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="warning" title="Registration review">
            Check the business details below match a real, operating restaurant before approving. Submitted {formatRelative(r.created_at)}.
          </Alert>
        </div>
      )}
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Orders · 30 days" icon="receipt" value={s.total_orders} />
        <StatCard label="Gross order value" icon="wallet" value={formatMoney(s.gross_sales)} />
        <StatCard label="Payments recorded" icon="card" value={formatMoney(s.amount_collected)} />
        <StatCard label="Team members" icon="users" value={s.members} />
      </div>
      <div className="dash-grid">
        <div className="stack">
          <Card title="Business information">
            <DetailList
              items={[
                ['Legal name', r.name],
                ['Cuisine', r.listing?.cuisine ?? '—'],
                ['Phone', r.phone || '—'],
                ['Address', r.address || '—'],
                ['Registered', formatDate(r.created_at)],
                ['Review status', <StatusBadge key="r" status={r.review_state} />],
                ['Operating', <StatusBadge key="o" status={r.is_active ? 'active' : 'inactive'} />],
              ]}
            />
            <p className="text-sm text-muted" style={{ marginTop: 16 }}>{r.description}</p>
          </Card>
          <Card title="Restaurant activity">
            {activity.length ? (
              activity.map((e) => (
                <div key={e.id} className="list-row">
                  <span className="spacer text-sm">
                    <span className="strong">{fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })}</span> {humanize(e.action).toLowerCase()}
                  </span>
                  <span className="list-row__meta">{formatRelative(e.created_at)}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">No recorded activity yet.</p>
            )}
          </Card>
        </div>
        <div className="stack">
          <Card title="Owner">
            <div className="row">
              <Avatar name={fullName(owner)} />
              <div>
                <p className="strong">{fullName(owner)}</p>
                <p className="text-sm text-muted">{owner?.email}</p>
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <DetailList items={[['Account', <StatusBadge key="a" status={owner?.is_active ? 'active' : 'deactivated'} />], ['Last sign-in', owner?.last_login ? formatRelative(owner.last_login) : 'Never']]} />
            </div>
          </Card>
          <Card title="Team">
            {members.map((m) => (
              <div key={m.id} className="list-row">
                <span className="spacer text-sm">{m.email}</span>
                <StatusBadge status={m.role} />
              </div>
            ))}
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={Boolean(act)}
        tone={act?.tone === 'danger' ? 'danger' : 'warning'}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          attempt(act.run, { toast, success: act.done })
          setConfirm(null)
        }}
        title={act?.title}
        body={act?.body}
        confirmLabel={act?.label}
      />
    </>
  )
}
