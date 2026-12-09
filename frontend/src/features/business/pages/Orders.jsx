import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  Button,
  Card,
  DataTable,
  Input,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  SegmentedControl,
  StatCard,
  StatusBadge,
  Tabs,
  usePagination,
  useToast,
} from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt } from '../../../data/store'
import { useActiveOrders, useGateway, useOrderCount, useOrders, usePaymentSummary, useTables } from '../../../data/gateway'
import { NEXT_STEP } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, formatRelative, today } from '../../../utils/format'
import { NewOrderModal } from '../components/NewOrderModal'
import { useNow } from '../../../utils/useNow'

const BOARD = [
  { status: 'pending', label: 'New' },
  { status: 'confirmed', label: 'Confirmed' },
  { status: 'preparing', label: 'In the kitchen' },
  { status: 'ready', label: 'Ready to serve' },
  { status: 'served', label: 'Served · awaiting payment' },
]

const TABS = [
  { value: 'active', label: 'Active', statuses: ['pending', 'confirmed', 'preparing', 'ready', 'served'] },
  { value: 'pending', label: 'Pending', statuses: ['pending'] },
  { value: 'completed', label: 'Completed', statuses: ['completed'] },
  { value: 'cancelled', label: 'Cancelled', statuses: ['cancelled'] },
  { value: 'all', label: 'All orders', statuses: null },
]

/** Payment state of one order. The summary API is for owners and managers; others see a dash. */
function PaymentCell({ rid, order, enabled }) {
  const summary = usePaymentSummary(rid, order, { enabled: enabled && order.status !== 'cancelled' })
  if (!summary.data) return <span className="text-subtle">—</span>
  return <StatusBadge status={summary.data.payment_status} />
}

function Ticket({ order, tableNumber, onAdvance, now }) {
  const minutes = Math.round((now - new Date(order.created_at)) / 60000)
  const step = NEXT_STEP[order.status]
  return (
    <article className="ticket">
      <div className="ticket__head">
        <Link to={`/app/orders/${order.id}`} className="strong">
          #{order.id}
        </Link>
        <span className={cx('text-xs', minutes > 30 && order.status !== 'served' ? 'ticket__age--late' : 'text-subtle')}>{minutes < 1 ? 'now' : `${minutes} min`}</span>
      </div>
      <p className="text-xs text-subtle">{tableNumber ? `Table ${tableNumber}` : 'Counter / takeaway'}</p>
      <ul className="ticket__items">
        {order.items.slice(0, 4).map((i) => (
          <li key={i.id}>
            {i.quantity}× {i.item_name}
          </li>
        ))}
        {order.items.length > 4 && <li className="text-subtle">+{order.items.length - 4} more</li>}
      </ul>
      {order.notes && <p className="text-xs" style={{ color: 'var(--color-warning)' }}>Note: {order.notes}</p>}
      <div className="row row--between">
        <span className="price text-sm">{formatMoney(order.total)}</span>
        {step && (
          <Button size="sm" variant={order.status === 'pending' ? 'primary' : 'secondary'} onClick={() => onAdvance(order, step.next)}>
            {step.label}
          </Button>
        )}
      </div>
    </article>
  )
}

export default function Orders() {
  const gateway = useGateway()
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState('active')
  const [view, setView] = useState('board')
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const now = useNow()

  // Orders in service load together; the other tabs load when opened, filtered by the API.
  const activeQuery = useActiveOrders(rid)
  const todayQuery = useOrders(rid, { date_from: today(), date_to: today() })
  const closedTab = ['completed', 'cancelled', 'all'].includes(tab)
  const closedQuery = useOrders(
    rid,
    { status: tab === 'all' ? undefined : tab, date_from: date || undefined, date_to: date || undefined },
    { enabled: closedTab },
  )
  const completedCount = useOrderCount(rid, 'completed')
  const cancelledCount = useOrderCount(rid, 'cancelled')
  const tables = useTables(rid).data ?? []
  const source = closedTab ? closedQuery : activeQuery
  const orders = source.data ?? []
  const tableNo = (id) => tables.find((t) => t.id === id)?.table_number
  const current = TABS.find((t) => t.value === tab)
  const filtered = orders.filter(
    (o) =>
      (!current.statuses || current.statuses.includes(o.status)) &&
      (!date || o.created_at.slice(0, 10) === date) &&
      (!query || `#${o.id} ${o.items.map((i) => i.item_name).join(' ')} table ${tableNo(o.table_id) ?? ''}`.toLowerCase().includes(query.toLowerCase())),
  )
  const pager = usePagination(filtered, 12)
  const todays = todayQuery.data ?? []
  const active = activeQuery.data ?? []
  const showBoard = tab === 'active' && view === 'board'
  const counts = { active: active.length, pending: active.filter((o) => o.status === 'pending').length, completed: completedCount.data, cancelled: cancelledCount.data }

  const advance = async (order, next) => {
    if (await attempt(() => gateway.transitionOrder(rid, order.id, next), { toast, success: `Order #${order.id} → ${next}` })) {
      activeQuery.reload()
      todayQuery.reload()
      if (next === 'completed') completedCount.reload()
    }
  }

  return (
    <>
      <PageHeader
        title="Orders"
        description="Every order from first ticket to final payment."
        actions={<Button icon="plus" onClick={() => setParams({ new: '1' })}>New order</Button>}
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Active now" icon="flame" value={active.length} hint={`${active.filter((o) => o.status === 'pending').length} waiting for confirmation`} />
        <StatCard label="Orders today" icon="receipt" value={todays.length} hint={`${todays.filter((o) => o.status === 'cancelled').length} cancelled`} />
        <StatCard label="Revenue today" icon="wallet" value={formatMoney(todays.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + Number(o.total), 0))} hint="Excluding cancellations" />
        <StatCard label="Awaiting payment" icon="card" value={active.filter((o) => o.status === 'served').length} hint="Served, not yet completed" />
      </div>

      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label="Order status"
            value={tab}
            onChange={(v) => {
              setTab(v)
              pager.setPage(1)
            }}
            tabs={TABS.map((t) => ({ value: t.value, label: t.label, count: counts[t.value] }))}
          />
        </div>
        <div className="toolbar">
          <SearchInput label="Search orders" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Input type="date" aria-label="Filter by day" value={date} max={today()} onChange={(e) => setDate(e.target.value)} style={{ width: 170 }} />
          {date && (
            <Button variant="ghost" size="sm" onClick={() => setDate('')}>
              Clear date
            </Button>
          )}
          <span className="spacer" />
          {tab === 'active' && (
            <SegmentedControl
              label="View"
              value={view}
              onChange={setView}
              options={[
                { value: 'board', label: 'Board' },
                { value: 'list', label: 'List' },
              ]}
            />
          )}
        </div>
        <QueryState query={source} label="orders">
        {showBoard ? (
          <div className="board" style={{ padding: 16 }}>
            {BOARD.map((col) => {
              const rows = filtered.filter((o) => o.status === col.status).reverse()
              return (
                <section key={col.status} className="board__column" aria-label={col.label}>
                  <div className="board__head">
                    <span>{col.label}</span>
                    <StatusBadge status={col.status} label={String(rows.length)} />
                  </div>
                  {rows.map((o) => (
                    <Ticket key={o.id} order={o} tableNumber={tableNo(o.table_id)} onAdvance={advance} now={now} />
                  ))}
                  {!rows.length && <p className="text-xs text-subtle" style={{ padding: 8 }}>Nothing here</p>}
                </section>
              )
            })}
          </div>
        ) : (
          <>
            <DataTable
              caption="Orders"
              rows={pager.slice}
              onRowClick={(o) => navigate(`/app/orders/${o.id}`)}
              columns={[
                { key: 'id', header: 'Order', primary: true, render: (o) => <span className="strong">#{o.id}</span> },
                { key: 'created_at', header: 'Placed', render: (o) => <span title={formatDateTime(o.created_at)}>{formatRelative(o.created_at)}</span> },
                { key: 'table', header: 'Table', render: (o) => (o.table_id ? `Table ${tableNo(o.table_id)}` : 'Counter') },
                { key: 'items', header: 'Items', mobile: false, render: (o) => <span className="text-muted">{o.items.reduce((s, i) => s + i.quantity, 0)} items</span> },
                { key: 'status', header: 'Status', render: (o) => <StatusBadge status={o.status} /> },
                { key: 'payment', header: 'Payment', render: (o) => <PaymentCell rid={rid} order={o} enabled={allowed('viewPayments')} /> },
                { key: 'total', header: 'Total', align: 'right', render: (o) => <span className="price">{formatMoney(o.total)}</span> },
              ]}
            />
            <Pagination {...pager} />
          </>
        )}
        </QueryState>
      </Card>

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
