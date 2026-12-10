import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
  DataTable,
  DetailList,
  Drawer,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
  usePagination,
} from '../../../components/ui'
import { DonutChart } from '../../../components/charts/Charts'
import { DateRangeFilter, useDateRange } from '../../../components/DateRange'
import { useWorkspace } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { change, methodBreakdown, ordersInRange, PAYMENT_METHODS, paymentMethodLabel, paymentSummary, performance } from '../../../data/selectors'
import { useT } from '../../../i18n/I18nProvider'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatMoney, formatPercent, fullName } from '../../../utils/format'

const METHOD_COLORS = { card: 'var(--chart-2)', cash: 'var(--chart-3)', mobile_money: 'var(--chart-1)', bank_transfer: 'var(--chart-4)' }
const methodLabel = paymentMethodLabel

export default function Payments() {
  const { db, version } = useData()
  const { t, k } = useT('business.payments')
  const { rid, restaurant } = useWorkspace()
  const range = useDateRange('30d')
  const [tab, setTab] = useState('transactions')
  const [method, setMethod] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(null)

  const data = useMemo(() => {
    const orders = ordersInRange(db, rid, range.start, range.end)
    const ids = new Set(orders.map((o) => o.id))
    const prev = performance(db, ordersInRange(db, rid, range.previous.start, range.previous.end))
    return {
      perf: performance(db, orders),
      prev,
      methods: methodBreakdown(db, orders),
      transactions: db.payments.filter((p) => ids.has(p.order_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)),
      outstanding: orders
        .filter((o) => o.status !== 'cancelled')
        .map((o) => ({ ...o, ...paymentSummary(db, o) }))
        .filter((o) => o.payment_status !== 'paid')
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    }
  }, [db, version, rid, range.start, range.end, range.previous.start, range.previous.end]) // eslint-disable-line react-hooks/exhaustive-deps

  const transactions = data.transactions.filter(
    (p) => (!method || p.payment_method === method) && (!query || `#${p.order_id} ${p.reference}`.toLowerCase().includes(query.toLowerCase())),
  )
  const txPager = usePagination(transactions, 12)
  const outPager = usePagination(data.outstanding, 12)
  const collectionRate = data.perf.gross_sales ? data.perf.amount_collected / data.perf.gross_sales : 0
  const tx = selected && db.payments.find((p) => p.id === selected)
  const txOrder = tx && db.orders.find((o) => o.id === tx.order_id)

  const exportRows = () =>
    downloadCsv(
      transactions.map((p) => ({ payment_id: p.id, order_id: p.order_id, recorded_at: p.created_at, method: p.payment_method, amount: p.amount, reference: p.reference, status: p.status })),
      `${restaurant.name}-payments-${range.start}-to-${range.end}`,
    )

  return (
    <>
      <PageHeader
        title={t('business.nav.payments')}
        description={k('description')}
        actions={
          <Button variant="secondary" icon="download" onClick={exportRows}>
            {k('exportCsv')}
          </Button>
        }
      />
      <div className="row row--wrap" style={{ marginBottom: 20 }}>
        <DateRangeFilter range={range} />
        <span className="text-sm text-muted">{range.label}</span>
      </div>

      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={t('business.overview.collected')} icon="wallet" value={formatMoney(data.perf.amount_collected)} delta={change(data.perf.amount_collected, data.prev.amount_collected)} />
        <StatCard label={t('business.orderDetail.outstanding')} icon="alert" value={formatMoney(data.perf.outstanding_amount)} hint={k('notFullyPaid', { count: data.outstanding.length })} />
        <StatCard label={k('collectionRate')} icon="checkCircle" value={formatPercent(collectionRate, 1)} hint={k('collectionHint')} />
        <StatCard label={k('transactions')} icon="receipt" value={data.transactions.length} hint={k('average', { amount: formatMoney(data.transactions.length ? data.perf.amount_collected / data.transactions.length : 0) })} />
      </div>

      <div className="dash-grid">
        <Card flush>
          <div style={{ padding: '0 16px' }}>
            <Tabs
              label={k('records')}
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'transactions', label: k('history'), count: data.transactions.length },
                { value: 'outstanding', label: k('balances'), count: data.outstanding.length },
              ]}
            />
          </div>
          {tab === 'transactions' ? (
            <>
              <div className="toolbar">
                <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
                <Select value={method} onChange={(e) => setMethod(e.target.value)} aria-label={k('method')} style={{ width: 180 }}>
                  <option value="">{k('allMethods')}</option>
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
              <DataTable
                caption={k('transactions')}
                rows={txPager.slice}
                onRowClick={(p) => setSelected(p.id)}
                columns={[
                  { key: 'id', header: k('col.payment'), primary: true, render: (p) => <span className="mono">PAY-{p.id}</span> },
                  { key: 'created_at', header: k('col.recorded'), render: (p) => formatDateTime(p.created_at) },
                  { key: 'order', header: k('col.order'), render: (p) => `#${p.order_id}` },
                  { key: 'method', header: k('col.method'), render: (p) => methodLabel(p.payment_method) },
                  { key: 'status', header: k('col.status'), mobile: false, render: (p) => <StatusBadge status={p.status} /> },
                  { key: 'amount', header: k('col.amount'), align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
                ]}
              />
              <Pagination {...txPager} />
            </>
          ) : (
            <>
              <DataTable
                caption={k('balances')}
                rows={outPager.slice}
                columns={[
                  { key: 'id', header: k('col.order'), primary: true, render: (o) => <Link to={`/app/orders/${o.id}`} className="strong">#{o.id}</Link> },
                  { key: 'created_at', header: k('col.placed'), render: (o) => formatDateTime(o.created_at) },
                  { key: 'status', header: k('col.orderStatus'), render: (o) => <StatusBadge status={o.status} /> },
                  { key: 'payment_status', header: k('col.payment'), render: (o) => <StatusBadge status={o.payment_status} /> },
                  { key: 'paid', header: k('col.paid'), align: 'right', render: (o) => formatMoney(o.paid_total) },
                  { key: 'due', header: k('col.due'), align: 'right', render: (o) => <span className="price" style={{ color: 'var(--color-danger)' }}>{formatMoney(o.outstanding_total)}</span> },
                ]}
              />
              <Pagination {...outPager} />
            </>
          )}
        </Card>
        <Card title={k('methods')} subtitle={k('methodsSubtitle')}>
          <DonutChart
            data={data.methods.map((m) => ({ label: methodLabel(m.payment_method), value: m.total_amount_paid, color: METHOD_COLORS[m.payment_method] }))}
            centerValue={formatMoney(data.perf.amount_collected, { compact: true })}
            centerLabel={k('collectedShort')}
            formatValue={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
      </div>

      <Drawer
        open={Boolean(tx)}
        onClose={() => setSelected(null)}
        title={tx ? k('paymentTitle', { id: tx.id }) : ''}
        description={tx ? formatDateTime(tx.created_at) : ''}
        footer={tx && <Link className="btn btn--secondary" to={`/app/orders/${tx.order_id}`}>{k('openOrder', { id: tx.order_id })}</Link>}
      >
        {tx && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <p className="stat__value">{formatMoney(tx.amount)}</p>
            <DetailList
              items={[
                [k('col.status'), <StatusBadge key="s" status={tx.status} />],
                [k('col.method'), methodLabel(tx.payment_method)],
                [k('reference'), <span key="r" className="mono">{tx.reference || '—'}</span>],
                [t('business.orderDetail.orderTotal'), formatMoney(txOrder?.total)],
                [k('recordedBy'), fullName(db.users.find((u) => u.id === tx.recorded_by_id))],
              ]}
            />
            <Alert tone="info">{k('permanent')}</Alert>
          </div>
        )}
      </Drawer>
    </>
  )
}
