import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Input,
  PageHeader,
  Pagination,
  SearchInput,
  SegmentedControl,
  StatCard,
  StatusBadge,
  statusLabel,
  Tabs,
  usePagination,
  useToast,
} from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { NEXT_STEP, ORDER_TRANSITIONS, ordersFor, paymentSummary } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, formatRelative, today } from '../../../utils/format'
import { NewOrderModal } from '../components/NewOrderModal'
import { useNow } from '../../../utils/useNow'
import { useI18n } from '../../../i18n/I18nProvider'

// Column and tab names: business.orders.board.<status> and business.orders.tabs.<value>.
// Board order: what needs action first (new orders), then the kitchen flow.
const FLOW = ['pending', 'confirmed', 'preparing', 'ready', 'served']

const TABS = [
  { value: 'active', statuses: ['pending', 'confirmed', 'preparing', 'ready', 'served'] },
  { value: 'pending', statuses: ['pending'] },
  { value: 'completed', statuses: ['completed'] },
  { value: 'cancelled', statuses: ['cancelled'] },
  { value: 'all', statuses: null },
]

function Ticket({ order, tableNumber, onChangeStatus, canCancel, now }) {
  const { t } = useI18n()
  const minutes = Math.round((now - new Date(order.created_at)) / 60000)
  const k = (key, vars) => t(`business.orders.${key}`, vars)
  // One button for the next step the backend allows, plus Cancel when the order can be cancelled.
  const step = NEXT_STEP[order.status]
  const cancellable = canCancel && ORDER_TRANSITIONS[order.status].includes('cancelled')
  return (
    <article className="ticket">
      <div className="ticket__head">
        <Link to={`/app/orders/${order.id}`} className="strong">
          #{order.id}
        </Link>
        <span className={cx('text-xs', minutes > 30 && order.status !== 'served' ? 'ticket__age--late' : 'text-subtle')}>{minutes < 1 ? t('business.orders.now') : t('business.orders.minutes', { count: minutes })}</span>
      </div>
      <p className="text-xs text-subtle">{tableNumber ? t('business.tableNumber', { number: tableNumber }) : t('business.orders.counterTakeaway')}</p>
      <ul className="ticket__items">
        {order.items.slice(0, 4).map((i) => (
          <li key={i.id}>
            {i.quantity}× {i.item_name}
          </li>
        ))}
        {order.items.length > 4 && <li className="text-subtle">{t('business.orders.more', { count: order.items.length - 4 })}</li>}
      </ul>
      {order.notes && <p className="text-xs" style={{ color: 'var(--color-warning)' }}>{t('business.orders.note', { note: order.notes })}</p>}
      <div className="row row--between">
        <span className="price text-sm">{formatMoney(order.total)}</span>
        <StatusBadge status={order.status} label={k(`board.${order.status}`)} />
      </div>
      <div className="row" style={{ '--gap': '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {cancellable && (
          <Button size="sm" variant="ghost" onClick={() => onChangeStatus(order, 'cancelled')}>
            {k('cancelOption')}
          </Button>
        )}
        {step && (
          <Button size="sm" variant={order.status === 'pending' ? 'primary' : 'secondary'} onClick={() => onChangeStatus(order, step.next)}>
            {step.label}
          </Button>
        )}
      </div>
    </article>
  )
}

export default function Orders() {
  const { db, version, actions } = useData()
  const { t } = useI18n()
  const k = (key, vars) => t(`business.orders.${key}`, vars)
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState('active')
  const [view, setView] = useState('board')
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const now = useNow()

  const orders = useMemo(() => ordersFor(db, rid), [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const tableNo = (id) => db.tables.find((t) => t.id === id)?.table_number
  const current = TABS.find((x) => x.value === tab)
  const filtered = orders.filter(
    (o) =>
      (!current.statuses || current.statuses.includes(o.status)) &&
      (!date || o.created_at.slice(0, 10) === date) &&
      (!query || `#${o.id} ${o.items.map((i) => i.item_name).join(' ')} ${t('business.tableNumber', { number: tableNo(o.table_id) ?? '' })}`.toLowerCase().includes(query.toLowerCase())),
  )
  const pager = usePagination(filtered, 12)
  const todays = orders.filter((o) => o.created_at.slice(0, 10) === today())
  const active = orders.filter((o) => TABS[0].statuses.includes(o.status))
  const showBoard = tab === 'active' && view === 'board'

  const [cancelling, setCancelling] = useState(null)
  const advance = (order, next) => attempt(() => actions.transitionOrder(order.id, next), { toast, success: k('advanced', { id: order.id, status: statusLabel(next) }) })
  // Moving forward saves at once; cancelling cannot be undone, so it asks first.
  const changeStatus = (order, next) => (next === 'cancelled' ? setCancelling(order) : advance(order, next))
  const boardOrders = [...filtered].sort((a, b) => FLOW.indexOf(a.status) - FLOW.indexOf(b.status) || a.created_at.localeCompare(b.created_at))
  // Same rule as the backend: owners and managers only, and never while the order holds money
  // (payments less refunds). Those orders are refunded from the order page first.
  const canCancel = (order) => allowed('manageOrders') && !(paymentSummary(db, order).paid_total > 0)

  return (
    <>
      <PageHeader
        title={t('business.nav.orders')}
        description={k('description')}
        actions={<Button icon="plus" onClick={() => setParams({ new: '1' })}>{t('business.overview.newOrder')}</Button>}
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('activeNow')} icon="flame" value={active.length} hint={k('waitingConfirmation', { count: active.filter((o) => o.status === 'pending').length })} />
        <StatCard label={t('business.overview.ordersToday')} icon="receipt" value={todays.length} hint={k('cancelledCount', { count: todays.filter((o) => o.status === 'cancelled').length })} />
        <StatCard label={k('revenueToday')} icon="wallet" value={formatMoney(todays.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + Number(o.total), 0))} hint={k('excludingCancellations')} />
        <StatCard label={k('awaitingPayment')} icon="card" value={active.filter((o) => o.status === 'served').length} hint={k('awaitingPaymentHint')} />
      </div>

      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label={k('statusLabel')}
            value={tab}
            onChange={(v) => {
              setTab(v)
              pager.setPage(1)
            }}
            tabs={TABS.map((x) => ({ value: x.value, label: k(`tabs.${x.value}`), count: x.statuses ? orders.filter((o) => x.statuses.includes(o.status)).length : undefined }))}
          />
        </div>
        <div className="toolbar">
          <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <Input type="date" aria-label={k('filterDay')} value={date} max={today()} onChange={(e) => setDate(e.target.value)} style={{ width: 170 }} />
          {date && (
            <Button variant="ghost" size="sm" onClick={() => setDate('')}>
              {k('clearDate')}
            </Button>
          )}
          <span className="spacer" />
          {tab === 'active' && (
            <SegmentedControl
              label={k('view')}
              value={view}
              onChange={setView}
              options={[
                { value: 'board', label: k('board.view') },
                { value: 'list', label: k('list') },
              ]}
            />
          )}
        </div>
        {showBoard ? (
          <div style={{ padding: 16 }}>
            {boardOrders.length ? (
              <div className="ticket-grid">
                {boardOrders.map((o) => (
                  <Ticket key={o.id} order={o} tableNumber={tableNo(o.table_id)} onChangeStatus={changeStatus} canCancel={canCancel(o)} now={now} />
                ))}
              </div>
            ) : (
              <p className="text-sm text-subtle">{k('nothingHere')}</p>
            )}
          </div>
        ) : (
          <>
            <DataTable
              caption={t('business.nav.orders')}
              rows={pager.slice}
              onRowClick={(o) => navigate(`/app/orders/${o.id}`)}
              columns={[
                { key: 'id', header: k('col.order'), primary: true, render: (o) => <span className="strong">#{o.id}</span> },
                { key: 'created_at', header: k('col.placed'), render: (o) => <span title={formatDateTime(o.created_at)}>{formatRelative(o.created_at)}</span> },
                { key: 'table', header: k('col.table'), render: (o) => (o.table_id ? t('business.tableNumber', { number: tableNo(o.table_id) }) : k('counter')) },
                { key: 'items', header: k('col.items'), mobile: false, render: (o) => <span className="text-muted">{t('business.items', { count: o.items.reduce((s, i) => s + i.quantity, 0) })}</span> },
                { key: 'status', header: k('col.status'), render: (o) => <StatusBadge status={o.status} /> },
                { key: 'payment', header: k('col.payment'), render: (o) => o.status === 'cancelled' || !allowed('viewPayments') ? <span className="text-subtle">—</span> : <StatusBadge status={paymentSummary(db, o).payment_status} /> },
                { key: 'total', header: k('col.total'), align: 'right', render: (o) => <span className="price">{formatMoney(o.total)}</span> },
              ]}
            />
            <Pagination {...pager} />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={!!cancelling}
        onClose={() => setCancelling(null)}
        onConfirm={() => {
          attempt(() => actions.transitionOrder(cancelling.id, 'cancelled'), { toast, success: t('business.orderDetail.cancelledToast', { id: cancelling.id }) })
          setCancelling(null)
        }}
        title={t('business.orderDetail.cancelTitle', { id: cancelling?.id })}
        body={t('business.orderDetail.cancelBody')}
        confirmLabel={t('business.orderDetail.cancel')}
      />
      {params.get('new') && (
        <NewOrderModal
          open
          rid={rid}
          onClose={() => setParams({})}
          onCreated={(order) => {
            setParams({})
            navigate(`/app/orders/${order.id}`)
          }}
        />
      )}
    </>
  )
}
