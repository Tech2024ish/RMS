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
import { addDays, formatDate, formatMoney, formatRelative, fullName, toISODate, today } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { codeLabel } from '../../../i18n/labels'
import { statusLabel } from '../../../components/ui'
import { cuisineLabel } from '../../shared/cuisines'
import { DeleteRestaurantDialog, RemoveMemberButton, RestaurantActiveDialog, RestaurantMenuCard, ReviewActions } from '../components/PlatformControls'

function stats(db, r) {
  const orders = ordersInRange(db, r.id, toISODate(addDays(new Date(), -29)), today())
  return { ...performance(db, orders), members: db.memberships.filter((m) => m.restaurant_id === r.id).length }
}

export function Restaurants() {
  const { db, version } = useData()
  const { t, k } = useT('admin.restaurants')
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
        title={t('admin.nav.restaurants')}
        description={k('description')}
        actions={
          <Button variant="secondary" icon="download" onClick={() => downloadCsv(visible.map((r) => ({ id: r.id, name: r.name, owner: r.owner?.email, status: r.review_state, active: r.is_active, orders_30d: r.total_orders, gross_30d: r.gross_sales.toFixed(2), created: r.created_at })), 'restaurants')}>
            {t('business.payments.exportCsv')}
          </Button>
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('total')} icon="store" value={rows.length} />
        <StatCard label={statusLabel('approved')} icon="checkCircle" value={count('approved')} />
        <StatCard label={k('awaiting')} icon="clock" value={count('pending_review')} />
        <StatCard label={statusLabel('suspended')} icon="ban" value={count('suspended')} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label={k('reviewStatus')}
            value={state}
            onChange={(v) => setParams(v === 'all' ? {} : { state: v })}
            options={[
              { value: 'all', label: t('ui.all') },
              { value: 'pending_review', label: k('inReview'), count: count('pending_review') },
              { value: 'approved', label: statusLabel('approved') },
              { value: 'suspended', label: statusLabel('suspended') },
            ]}
          />
        </div>
        <DataTable
          caption={t('admin.nav.restaurants')}
          rows={pager.slice}
          onRowClick={(r) => navigate(`/admin/restaurants/${r.id}`)}
          empty={<EmptyState icon="store" title={k('noMatch')} />}
          columns={[
            {
              key: 'name',
              header: k('col.restaurant'),
              primary: true,
              render: (r) => (
                <span>
                  <span className="strong" style={{ display: 'block' }}>{r.name}</span>
                  <span className="text-xs text-subtle">{r.address}</span>
                </span>
              ),
            },
            { key: 'owner', header: statusLabel('owner'), render: (r) => r.owner?.email },
            { key: 'status', header: k('col.status'), render: (r) => <StatusBadge status={r.review_state} /> },
            { key: 'active', header: k('col.operating'), mobile: false, render: (r) => <StatusBadge status={r.is_active ? 'active' : 'inactive'} /> },
            { key: 'orders', header: k('col.orders30'), align: 'right', render: (r) => r.total_orders },
            { key: 'gross', header: k('col.gross30'), align: 'right', render: (r) => formatMoney(r.gross_sales) },
            { key: 'created', header: k('col.registered'), mobile: false, render: (r) => formatDate(r.created_at) },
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
  const { t, k } = useT('admin.restaurants')
  const toast = useToast()
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(null)
  const [toggling, setToggling] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const r = db.restaurants.find((x) => x.id === Number(restaurantId))
  if (!r) return <EmptyState icon="store" title={k('notFound')} action={<ButtonLink to="/admin/restaurants" variant="secondary">{k('all')}</ButtonLink>} />
  const owner = db.users.find((u) => u.id === r.owner_id)
  const s = stats(db, r)
  const members = db.memberships.filter((m) => m.restaurant_id === r.id)
  const activity = db.audit.filter((e) => e.restaurant_id === r.id).slice(0, 8)
  const reviews = (db.reviews ?? []).filter((x) => x.restaurant_id === r.id)

  const ACTIONS = {
    approve: { title: k('approveTitle', { name: r.name }), body: k('approveBody'), label: k('approveConfirm'), tone: 'primary', run: () => actions.setRestaurantReview(r.id, 'approved'), done: k('approved') },
    suspend: { title: k('suspendTitle', { name: r.name }), body: k('suspendBody'), label: k('suspendConfirm'), tone: 'danger', run: () => actions.setRestaurantReview(r.id, 'suspended'), done: k('suspended') },
    reinstate: { title: k('reinstateTitle', { name: r.name }), body: k('reinstateBody'), label: k('reinstate'), tone: 'primary', run: () => actions.setRestaurantReview(r.id, 'approved'), done: k('reinstated') },
  }
  const act = ACTIONS[confirm]

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: t('admin.nav.restaurants'), to: '/admin/restaurants' }, { label: r.name }]}
        title={r.name}
        description={r.address}
        actions={
          <>
            {r.review_state === 'pending_review' && (
              <>
                <Button variant="secondary" onClick={() => setConfirm('suspend')}>
                  {k('reject')}
                </Button>
                <Button icon="check" onClick={() => setConfirm('approve')}>
                  {k('approve')}
                </Button>
              </>
            )}
            {r.review_state === 'approved' && (
              <Button variant="destructive" icon="ban" onClick={() => setConfirm('suspend')}>
                {k('suspend')}
              </Button>
            )}
            {r.review_state === 'suspended' && <Button onClick={() => setConfirm('reinstate')}>{k('reinstate')}</Button>}
            <Button variant={r.is_active ? 'secondary' : 'primary'} icon={r.is_active ? 'pause' : 'playCircle'} onClick={() => setToggling(true)}>
              {r.is_active ? t('admin.controls.deactivate') : t('admin.controls.reactivate')}
            </Button>
            <Button variant="ghost" icon="trash" style={{ color: 'var(--color-danger)' }} onClick={() => setDeleting(true)}>
              {t('admin.controls.deleteRestaurant')}
            </Button>
          </>
        }
      />
      {!r.is_active && (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="warning" title={t(r.deactivated_by_admin ? 'admin.controls.lockedTitle' : 'admin.controls.pausedTitle')}>
            {t(r.deactivated_by_admin ? 'admin.controls.lockedBody' : 'admin.controls.pausedBody')}
          </Alert>
        </div>
      )}
      {r.review_state === 'pending_review' && (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="warning" title={k('reviewTitle')}>
            {k('reviewBody', { when: formatRelative(r.created_at) })}
          </Alert>
        </div>
      )}
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={t('business.overview.orders30')} icon="receipt" value={s.total_orders} />
        <StatCard label={t('admin.overview.gov')} icon="wallet" value={formatMoney(s.gross_sales)} />
        <StatCard label={t('admin.overview.paymentsRecorded')} icon="card" value={formatMoney(s.amount_collected)} />
        <StatCard label={t('business.team.members')} icon="users" value={s.members} />
      </div>
      <div className="dash-grid">
        <div className="stack">
          <Card title={t('business.profile.business')}>
            <DetailList
              items={[
                [k('legalName'), r.name],
                [t('business.profile.f.cuisine'), r.listing?.cuisine ? cuisineLabel(r.listing.cuisine) : '—'],
                [t('auth.fields.phone'), r.phone || '—'],
                [t('business.profile.f.address'), r.address || '—'],
                [k('col.registered'), formatDate(r.created_at)],
                [k('reviewStatus'), <StatusBadge key="r" status={r.review_state} />],
                [k('col.operating'), <StatusBadge key="o" status={r.is_active ? 'active' : 'inactive'} />],
              ]}
            />
            <p className="text-sm text-muted" style={{ marginTop: 16 }}>{r.description}</p>
          </Card>
          <RestaurantMenuCard restaurantId={r.id} />
          <Card title={t('admin.controls.reviews')} subtitle={t('admin.controls.reviewsSubtitle')}>
            {reviews.length ? (
              reviews.map((x) => (
                <div key={x.id} className="list-row" style={{ alignItems: 'flex-start' }}>
                  <span className="spacer text-sm">
                    <span className="strong">{'★'.repeat(x.rating)}</span> · {x.customer_name || x.customer_email}
                    {x.hidden && <> · <StatusBadge status="hidden" /></>}
                    {x.comment && <span className="text-muted" style={{ display: 'block' }}>{x.comment}</span>}
                  </span>
                  <ReviewActions review={x} />
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">{t('admin.controls.noReviews')}</p>
            )}
          </Card>
          <Card title={k('activity')}>
            {activity.length ? (
              activity.map((e) => (
                <div key={e.id} className="list-row">
                  <span className="spacer text-sm">
                    <span className="strong">{fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })}</span> · {codeLabel('audit', e.action)}
                  </span>
                  <span className="list-row__meta">{formatRelative(e.created_at)}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">{t('business.team.noActivity')}</p>
            )}
          </Card>
        </div>
        <div className="stack">
          <Card title={statusLabel('owner')}>
            <div className="row">
              <Avatar name={fullName(owner)} />
              <div>
                <p className="strong">{fullName(owner)}</p>
                <p className="text-sm text-muted">{owner?.email}</p>
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              <DetailList items={[[t('business.team.account'), <StatusBadge key="a" status={owner?.is_active ? 'active' : 'deactivated'} />], [t('business.team.lastSignIn'), owner?.last_login ? formatRelative(owner.last_login) : t('business.inventory.never')]]} />
            </div>
          </Card>
          <Card title={k('team')}>
            {members.map((m) => (
              <div key={m.id} className="list-row">
                <span className="spacer text-sm">{m.email}</span>
                <StatusBadge status={m.role} />
                <RemoveMemberButton membership={m} compact />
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
      {toggling && <RestaurantActiveDialog restaurant={r} onClose={() => setToggling(false)} />}
      {deleting && (
        <DeleteRestaurantDialog
          restaurant={r}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false)
            navigate('/admin/restaurants', { replace: true })
          }}
        />
      )}
    </>
  )
}
