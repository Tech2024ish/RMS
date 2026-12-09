import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
  DataTable,
  DetailList,
  Drawer,
  EmptyState,
  PageHeader,
  Pagination,
  QueryState,
  SearchInput,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
  usePagination,
  useToast,
} from '../../../components/ui'
import { DonutChart } from '../../../components/charts/Charts'
import { DateRangeFilter, useDateRange } from '../../../components/DateRange'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { usePaymentsOverview, usePeople } from '../../../data/gateway'
import { change, PAYMENT_METHODS } from '../../../data/selectors'
import { API_MODE } from '../../../api/config'
import { exportCsv } from '../../../api/services/insights'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatMoney, formatPercent } from '../../../utils/format'

const METHOD_COLORS = { card: 'var(--chart-2)', cash: 'var(--chart-3)', mobile_money: 'var(--chart-1)', bank_transfer: 'var(--chart-4)' }
const methodLabel = (v) => PAYMENT_METHODS.find((m) => m.value === v)?.label ?? v

export default function Payments() {
  const { db } = useData()
  const { rid, restaurant, allowed } = useWorkspace()
  const toast = useToast()
  const range = useDateRange('30d')
  const [tab, setTab] = useState('transactions')
  const [method, setMethod] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)

  const overview = usePaymentsOverview(rid, range)
  const people = usePeople(rid, { enabled: allowed('viewMembers') })
  const data = overview.data
  // No restaurant-wide payments endpoint exists, so the API cannot list transactions (null).
  const hasTransactions = Array.isArray(data?.transactions)

  const transactions = (data?.transactions ?? []).filter(
    (p) => (!method || p.payment_method === method) && (!query || `#${p.order_id} ${p.reference}`.toLowerCase().includes(query.toLowerCase())),
  )
  const txPager = usePagination(transactions, 12)
  const outPager = usePagination(data?.outstanding ?? [], 12)
  const collectionRate = data?.perf.gross_sales ? data.perf.amount_collected / data.perf.gross_sales : 0
  // Transactions (and so this drawer) exist in demo mode only.
  const tx = selected && transactions.find((p) => p.id === selected)
  const txOrder = tx && db.orders.find((o) => o.id === tx.order_id)

  const exportRows = () =>
    API_MODE
      ? // The API's payment-collection export: a summary row, then one row per method.
        attempt(() => exportCsv(rid, tab === 'outstanding' ? 'outstanding-payments' : 'payment-collection', range), { toast })
      : downloadCsv(
          transactions.map((p) => ({ payment_id: p.id, order_id: p.order_id, recorded_at: p.created_at, method: p.payment_method, amount: p.amount, reference: p.reference, status: p.status })),
          `${restaurant.name}-payments-${range.start}-to-${range.end}`,
        )

  return (
    <>
      <PageHeader
        title="Payments"
        description="Internal records of payments taken for orders. RMS records payments; it does not process them."
        actions={
          <Button variant="secondary" icon="download" onClick={exportRows}>
            Export CSV
          </Button>
        }
      />
      <div className="row row--wrap" style={{ marginBottom: 20 }}>
        <DateRangeFilter range={range} />
        <span className="text-sm text-muted">{range.label}</span>
      </div>

      <QueryState query={overview} label="payments">
      {data && (
      <>
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Collected" icon="wallet" value={formatMoney(data.perf.amount_collected)} delta={change(data.perf.amount_collected, data.prev.amount_collected)} />
        <StatCard label="Outstanding" icon="alert" value={formatMoney(data.perf.outstanding_amount)} hint={`${data.outstanding.length} orders not fully paid`} />
        <StatCard label="Collection rate" icon="checkCircle" value={formatPercent(collectionRate, 1)} hint="Collected ÷ gross sales" />
        <StatCard label="Transactions" icon="receipt" value={data.transaction_count} hint={`Average ${formatMoney(data.transaction_count ? data.perf.amount_collected / data.transaction_count : 0)}`} />
      </div>

      <div className="dash-grid">
        <Card flush>
          <div style={{ padding: '0 16px' }}>
            <Tabs
              label="Payment records"
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'transactions', label: 'Transaction history', count: data.transaction_count },
                { value: 'outstanding', label: 'Outstanding balances', count: data.outstanding.length },
              ]}
            />
          </div>
          {tab === 'transactions' && !hasTransactions ? (
            <EmptyState
              icon="receipt"
              title="Transaction history is not available yet"
              body="RMS cannot list every payment for a restaurant yet. Open an order to see the payments recorded for it, or export the payment collection summary."
              action={<Button variant="secondary" icon="download" onClick={exportRows}>Export CSV</Button>}
            />
          ) : tab === 'transactions' ? (
            <>
              <div className="toolbar">
                <SearchInput label="Order or reference" value={query} onChange={(e) => setQuery(e.target.value)} />
                <Select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Payment method" style={{ width: 180 }}>
                  <option value="">All methods</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
              <DataTable
                caption="Transactions"
                rows={txPager.slice}
                onRowClick={(p) => setSelected(p.id)}
                columns={[
                  { key: 'id', header: 'Payment', primary: true, render: (p) => <span className="mono">PAY-{p.id}</span> },
                  { key: 'created_at', header: 'Recorded', render: (p) => formatDateTime(p.created_at) },
                  { key: 'order', header: 'Order', render: (p) => `#${p.order_id}` },
                  { key: 'method', header: 'Method', render: (p) => methodLabel(p.payment_method) },
                  { key: 'status', header: 'Status', mobile: false, render: (p) => <StatusBadge status={p.status} /> },
                  { key: 'amount', header: 'Amount', align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
                ]}
              />
              <Pagination {...txPager} />
            </>
          ) : (
            <>
              <DataTable
                caption="Outstanding balances"
                rows={outPager.slice}
                columns={[
                  { key: 'id', header: 'Order', primary: true, render: (o) => <Link to={`/app/orders/${o.id}`} className="strong">#{o.id}</Link> },
                  { key: 'created_at', header: 'Placed', render: (o) => formatDateTime(o.created_at) },
                  { key: 'status', header: 'Order status', render: (o) => <StatusBadge status={o.status} /> },
                  { key: 'payment_status', header: 'Payment', render: (o) => <StatusBadge status={o.payment_status} /> },
                  { key: 'paid', header: 'Paid', align: 'right', render: (o) => formatMoney(o.paid_total) },
                  { key: 'due', header: 'Due', align: 'right', render: (o) => <span className="price" style={{ color: 'var(--color-danger)' }}>{formatMoney(o.outstanding_total)}</span> },
                ]}
              />
              <Pagination {...outPager} />
            </>
          )}
        </Card>
        <Card title="Payment methods" subtitle="Share of collected amount">
          <DonutChart
            data={data.methods.map((m) => ({ label: m.label, value: m.total_amount_paid, color: METHOD_COLORS[m.payment_method] }))}
            centerValue={formatMoney(data.perf.amount_collected, { compact: true })}
            centerLabel="collected"
            formatValue={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
      </div>
      </>
      )}
      </QueryState>

      <Drawer
        open={Boolean(tx)}
        onClose={() => setSelected(null)}
        title={tx ? `Payment PAY-${tx.id}` : ''}
        description={tx ? formatDateTime(tx.created_at) : ''}
        footer={tx && <Link className="btn btn--secondary" to={`/app/orders/${tx.order_id}`}>Open order #{tx.order_id}</Link>}
      >
        {tx && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <p className="stat__value">{formatMoney(tx.amount)}</p>
            <DetailList
              items={[
                ['Status', <StatusBadge key="s" status={tx.status} />],
                ['Method', methodLabel(tx.payment_method)],
                ['Reference', <span key="r" className="mono">{tx.reference || '—'}</span>],
                ['Order total', formatMoney(txOrder?.total)],
                ['Recorded by', people(tx.recorded_by_id)],
              ]}
            />
            <Alert tone="info">Payment records are permanent. To correct a mistake, record an adjustment with your accountant; records are never edited or deleted.</Alert>
          </div>
        )}
      </Drawer>
    </>
  )
}
