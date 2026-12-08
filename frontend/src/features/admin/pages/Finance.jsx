import { useMemo, useState } from 'react'
import { Button, Card, DataTable, PageHeader, Pagination, SearchInput, Select, StatCard, StatusBadge, usePagination, useToast } from '../../../components/ui'
import { DonutChart, TrendChart } from '../../../components/charts/Charts'
import { DateRangeFilter, useDateRange } from '../../../components/DateRange'
import { useData } from '../../../data/store'
import { change, methodBreakdown, ordersInRange, PAYMENT_METHODS, performance, salesTrend } from '../../../data/selectors'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatMoney, formatPercent, formatShortDate } from '../../../utils/format'

export function Transactions() {
  const { db, version } = useData()
  const range = useDateRange('30d')
  const [restaurant, setRestaurant] = useState('')
  const [method, setMethod] = useState('')
  const [query, setQuery] = useState('')

  const rows = useMemo(
    () =>
      db.payments
        .filter((p) => p.created_at.slice(0, 10) >= range.start && p.created_at.slice(0, 10) <= range.end)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [db, version, range.start, range.end], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const visible = rows.filter((p) => (!restaurant || p.restaurant_id === Number(restaurant)) && (!method || p.payment_method === method) && (!query || `PAY-${p.id} #${p.order_id} ${p.reference}`.toLowerCase().includes(query.toLowerCase())))
  const pager = usePagination(visible, 15)
  const total = visible.reduce((s, p) => s + Number(p.amount), 0)
  const name = (id) => db.restaurants.find((r) => r.id === id)?.name

  return (
    <>
      <PageHeader
        title="Platform transactions"
        description="Payment records from every restaurant. Restaurants record payments; RMS does not process them."
        actions={<Button variant="secondary" icon="download" onClick={() => downloadCsv(visible.map((p) => ({ id: p.id, restaurant: name(p.restaurant_id), order: p.order_id, method: p.payment_method, amount: p.amount, reference: p.reference, recorded_at: p.created_at })), `platform-transactions-${range.start}-${range.end}`)}>Export CSV</Button>}
      />
      <div style={{ marginBottom: 20 }}>
        <DateRangeFilter range={range} />
      </div>
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Transactions" icon="receipt" value={visible.length} />
        <StatCard label="Amount recorded" icon="wallet" value={formatMoney(total, { compact: total > 99999 })} />
        <StatCard label="Average payment" icon="card" value={formatMoney(visible.length ? total / visible.length : 0)} />
        <StatCard label="Restaurants" icon="store" value={new Set(visible.map((p) => p.restaurant_id)).size} hint="With payments in range" />
      </div>
      <Card flush>
        <div className="toolbar">
          <SearchInput label="Payment, order or reference" value={query} onChange={(e) => setQuery(e.target.value)} />
          <Select value={restaurant} onChange={(e) => setRestaurant(e.target.value)} aria-label="Restaurant" style={{ width: 220 }}>
            <option value="">All restaurants</option>
            {db.restaurants.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </Select>
          <Select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method" style={{ width: 170 }}>
            <option value="">All methods</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Transactions"
          rows={pager.slice}
          columns={[
            { key: 'id', header: 'Payment', primary: true, render: (p) => <span className="mono">PAY-{p.id}</span> },
            { key: 'restaurant', header: 'Restaurant', render: (p) => name(p.restaurant_id) },
            { key: 'order', header: 'Order', render: (p) => `#${p.order_id}` },
            { key: 'method', header: 'Method', render: (p) => PAYMENT_METHODS.find((m) => m.value === p.payment_method)?.label },
            { key: 'status', header: 'Status', mobile: false, render: (p) => <StatusBadge status={p.status} /> },
            { key: 'at', header: 'Recorded', render: (p) => formatDateTime(p.created_at) },
            { key: 'amount', header: 'Amount', align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
          ]}
        />
        <Pagination {...pager} />
      </Card>
    </>
  )
}

export function FinancialReports() {
  const { db, version } = useData()
  const toast = useToast()
  const range = useDateRange('30d')
  const r = useMemo(() => {
    const orders = ordersInRange(db, null, range.start, range.end)
    const byRestaurant = db.restaurants
      .map((x) => ({ restaurant: x, ...performance(db, orders.filter((o) => o.restaurant_id === x.id)) }))
      .filter((x) => x.total_orders)
      .sort((a, b) => b.gross_sales - a.gross_sales)
    return {
      perf: performance(db, orders),
      prev: performance(db, ordersInRange(db, null, range.previous.start, range.previous.end)),
      trend: salesTrend(db, orders, range.start, range.end, range.length > 45 ? 'week' : 'day'),
      methods: methodBreakdown(db, orders),
      byRestaurant,
    }
  }, [db, version, range.start, range.end, range.previous.start, range.previous.end, range.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const exportAll = () => {
    downloadCsv(
      r.byRestaurant.map((x) => ({ restaurant: x.restaurant.name, orders: x.total_orders, gross_sales: x.gross_sales.toFixed(2), collected: x.amount_collected.toFixed(2), outstanding: x.outstanding_amount.toFixed(2), average_order: x.average_order_value.toFixed(2) })),
      `platform-financial-summary-${range.start}-${range.end}`,
    )
    toast.success('Financial summary exported')
  }

  return (
    <>
      <PageHeader title="Financial reports" description="Order value and payment records across the platform." actions={<Button icon="download" onClick={exportAll}>Export summary</Button>} />
      <div style={{ marginBottom: 20 }}>
        <DateRangeFilter range={range} />
      </div>
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Gross order value" value={formatMoney(r.perf.gross_sales, { compact: true })} delta={change(r.perf.gross_sales, r.prev.gross_sales)} />
        <StatCard label="Payments recorded" value={formatMoney(r.perf.amount_collected, { compact: true })} delta={change(r.perf.amount_collected, r.prev.amount_collected)} />
        <StatCard label="Collection rate" value={formatPercent(r.perf.gross_sales ? r.perf.amount_collected / r.perf.gross_sales : 0, 1)} />
        <StatCard label="Average order" value={formatMoney(r.perf.average_order_value)} delta={change(r.perf.average_order_value, r.prev.average_order_value)} />
      </div>
      <div className="dash-grid" style={{ marginBottom: 16 }}>
        <Card title="Order value over time">
          <TrendChart
            data={r.trend.map((t) => ({ label: formatShortDate(t.period), gross_sales: t.gross_sales, paid_amount: t.paid_amount }))}
            series={[
              { key: 'gross_sales', label: 'Gross order value', color: 'var(--chart-2)' },
              { key: 'paid_amount', label: 'Recorded payments', color: 'var(--chart-3)' },
            ]}
            formatValue={(v) => formatMoney(v)}
            formatAxis={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
        <Card title="Payment methods">
          <DonutChart data={r.methods.map((m, i) => ({ label: m.label, value: m.total_amount_paid, color: `var(--chart-${i + 1})` }))} centerValue={formatMoney(r.perf.amount_collected, { compact: true })} centerLabel="recorded" formatValue={(v) => formatMoney(v, { compact: true })} />
        </Card>
      </div>
      <Card flush title="By restaurant">
        <DataTable
          caption="Financial summary by restaurant"
          rowKey="name"
          rows={r.byRestaurant.map((x) => ({ ...x, name: x.restaurant.name }))}
          columns={[
            { key: 'name', header: 'Restaurant', primary: true, render: (x) => <span className="strong">{x.name}</span> },
            { key: 'orders', header: 'Orders', align: 'right', render: (x) => x.total_orders },
            { key: 'gross', header: 'Gross', align: 'right', render: (x) => formatMoney(x.gross_sales) },
            { key: 'collected', header: 'Recorded', align: 'right', render: (x) => formatMoney(x.amount_collected) },
            { key: 'outstanding', header: 'Outstanding', align: 'right', render: (x) => formatMoney(x.outstanding_amount) },
            { key: 'aov', header: 'Avg. order', align: 'right', mobile: false, render: (x) => formatMoney(x.average_order_value) },
          ]}
        />
      </Card>
    </>
  )
}
