import { useMemo, useState } from 'react'
import { Button, Card, DataTable, PageHeader, SegmentedControl, StatCard, StatusBadge, Tabs, useToast } from '../../../components/ui'
import { BarChart, DonutChart, TrendChart } from '../../../components/charts/Charts'
import { DateRangeFilter, useDateRange } from '../../../components/DateRange'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import {
  change,
  inventoryFor,
  itemSales,
  methodBreakdown,
  ordersInRange,
  performance,
  salesTrend,
  statusBreakdown,
} from '../../../data/selectors'
import { downloadCsv } from '../../../utils/csv'
import { formatMoney, formatNumber, formatPercent, formatShortDate, humanize, parseDate, toNumber } from '../../../utils/format'

const STATUS_COLORS = {
  pending: 'var(--color-warning)',
  confirmed: 'var(--chart-2)',
  preparing: 'var(--chart-5)',
  ready: 'var(--chart-3)',
  served: 'var(--chart-4)',
  completed: 'var(--color-success)',
  cancelled: 'var(--color-danger)',
}

export default function Reports() {
  const { db, version, actions } = useData()
  const { rid, restaurant } = useWorkspace()
  const toast = useToast()
  const range = useDateRange('30d')
  const [tab, setTab] = useState('revenue')
  const [grouping, setGrouping] = useState('day')

  const r = useMemo(() => {
    const orders = ordersInRange(db, rid, range.start, range.end)
    const reservations = db.reservations.filter((x) => x.restaurant_id === rid && x.reservation_date >= range.start && x.reservation_date <= range.end)
    const prevReservations = db.reservations.filter((x) => x.restaurant_id === rid && x.reservation_date >= range.previous.start && x.reservation_date <= range.previous.end)
    const inventory = inventoryFor(db, rid)
    const movements = db.movements.filter((m) => m.restaurant_id === rid && m.created_at.slice(0, 10) >= range.start && m.created_at.slice(0, 10) <= range.end)
    return {
      orders,
      perf: performance(db, orders),
      prev: performance(db, ordersInRange(db, rid, range.previous.start, range.previous.end)),
      trend: salesTrend(db, orders, range.start, range.end, grouping),
      items: itemSales(orders),
      methods: methodBreakdown(db, orders),
      statuses: statusBreakdown(orders),
      reservations,
      prevReservations,
      inventory,
      movements,
    }
  }, [db, version, rid, range.start, range.end, range.previous.start, range.previous.end, grouping]) // eslint-disable-line react-hooks/exhaustive-deps

  const slug = `${restaurant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${range.start}-to-${range.end}`
  const exportCsv = (rows, name) => {
    downloadCsv(rows, `${name}-${slug}`)
    toast.success('Export ready', `${rows.length} rows downloaded as CSV`)
  }

  /** Server-side CSV (the authoritative figures; each export is recorded in the audit log). */
  const serverExport = (report, extra = {}) =>
    attempt(() => actions.exportReport(rid, report, { start_date: range.start, end_date: range.end, ...extra }), { toast, success: 'Export downloaded' })

  const resStatus = (s) => r.reservations.filter((x) => x.status === s).length
  const covers = r.reservations.filter((x) => x.status !== 'cancelled').reduce((s, x) => s + x.party_size, 0)
  const weekday = Array.from({ length: 7 }, (_, i) => {
    const day = (i + 1) % 7
    return {
      label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day],
      value: r.reservations.filter((x) => x.status !== 'cancelled' && parseDate(x.reservation_date).getDay() === day).length,
    }
  })

  return (
    <>
      <PageHeader
        title="Reports"
        description="Business results for any period, ready to export for your accountant or investors."
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={() => serverExport('reports/financial-summary')}>
              Financial summary
            </Button>
            <Button variant="secondary" icon="download" onClick={() => serverExport('reports/outstanding-payments')}>
              Unpaid orders
            </Button>
            <DateRangeFilter range={range} />
          </>
        }
      />
      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label="Report"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'revenue', label: 'Revenue' },
              { value: 'orders', label: 'Orders' },
              { value: 'reservations', label: 'Reservations' },
              { value: 'inventory', label: 'Inventory' },
            ]}
          />
        </div>
        <div style={{ padding: 20 }} className="stack">
          <p className="text-sm text-muted">
            {range.label} · compared with {formatShortDate(range.previous.start)} – {formatShortDate(range.previous.end)}
          </p>

          {tab === 'revenue' && (
            <>
              <div className="grid grid--4">
                <StatCard label="Gross sales" value={formatMoney(r.perf.gross_sales)} delta={change(r.perf.gross_sales, r.prev.gross_sales)} />
                <StatCard label="Collected" value={formatMoney(r.perf.amount_collected)} delta={change(r.perf.amount_collected, r.prev.amount_collected)} />
                <StatCard label="Outstanding" value={formatMoney(r.perf.outstanding_amount)} hint={`${r.perf.unpaid_order_count + r.perf.partially_paid_order_count} orders`} />
                <StatCard label="Average order" value={formatMoney(r.perf.average_order_value)} delta={change(r.perf.average_order_value, r.prev.average_order_value)} />
              </div>
              <Card
                title="Sales trend"
                action={
                  <div className="row">
                    <SegmentedControl
                      label="Group by"
                      value={grouping}
                      onChange={setGrouping}
                      options={[
                        { value: 'day', label: 'Day' },
                        { value: 'week', label: 'Week' },
                        { value: 'month', label: 'Month' },
                      ]}
                    />
                    <Button variant="secondary" size="sm" icon="download" onClick={() => serverExport('analytics/sales-trends', { group_by: grouping })}>
                      CSV
                    </Button>
                  </div>
                }
              >
                <TrendChart
                  data={r.trend.map((t) => ({ label: formatShortDate(t.period), gross_sales: t.gross_sales, paid_amount: t.paid_amount }))}
                  series={[
                    { key: 'gross_sales', label: 'Gross sales', color: 'var(--chart-1)' },
                    { key: 'paid_amount', label: 'Collected', color: 'var(--chart-2)' },
                  ]}
                  formatValue={(v) => formatMoney(v)}
                  formatAxis={(v) => formatMoney(v, { compact: true })}
                />
              </Card>
              <div className="dash-grid">
                <Card
                  flush
                  title="Revenue by dish"
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => exportCsv(r.items.map((i) => ({ item: i.item_name, quantity_sold: i.quantity_sold, orders: i.order_count, gross_sales: i.gross_sales.toFixed(2) })), 'revenue-by-menu-item')}>CSV</Button>}
                >
                  <DataTable
                    caption="Revenue by dish"
                    rowKey="item_name"
                    rows={[...r.items].sort((a, b) => b.gross_sales - a.gross_sales).slice(0, 10)}
                    columns={[
                      { key: 'item_name', header: 'Dish', primary: true, render: (i) => <span className="strong">{i.item_name}</span> },
                      { key: 'quantity_sold', header: 'Sold', align: 'right' },
                      { key: 'order_count', header: 'Orders', align: 'right', mobile: false },
                      { key: 'gross_sales', header: 'Revenue', align: 'right', render: (i) => formatMoney(i.gross_sales) },
                      { key: 'share', header: 'Share', align: 'right', render: (i) => formatPercent(r.perf.gross_sales ? i.gross_sales / r.perf.gross_sales : 0, 1) },
                    ]}
                  />
                </Card>
                <Card
                  title="Payment methods"
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => serverExport('reports/payment-methods')}>CSV</Button>}
                >
                  <DonutChart
                    data={r.methods.map((m, i) => ({ label: m.label, value: m.total_amount_paid, color: `var(--chart-${i + 1})` }))}
                    centerValue={formatMoney(r.perf.amount_collected, { compact: true })}
                    centerLabel="collected"
                    formatValue={(v) => formatMoney(v, { compact: true })}
                  />
                </Card>
              </div>
            </>
          )}

          {tab === 'orders' && (
            <>
              <div className="grid grid--4">
                <StatCard label="Orders" value={formatNumber(r.perf.total_orders)} delta={change(r.perf.total_orders, r.prev.total_orders)} />
                <StatCard label="Cancelled" value={formatNumber(r.perf.cancelled_orders)} hint={formatPercent(r.orders.length ? r.perf.cancelled_orders / r.orders.length : 0, 1) + ' cancellation rate'} />
                <StatCard label="Fully paid" value={formatNumber(r.perf.paid_order_count)} hint="Orders with no balance" />
                <StatCard label="Items per order" value={formatNumber(r.perf.total_orders ? r.items.reduce((s, i) => s + i.quantity_sold, 0) / r.perf.total_orders : 0, 1)} hint="Average basket size" />
              </div>
              <div className="dash-grid">
                <Card title="Orders over time">
                  <BarChart data={r.trend.map((t) => ({ label: formatShortDate(t.period), value: t.order_count }))} />
                </Card>
                <Card
                  title="Order statuses"
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => serverExport('reports/order-statuses')}>CSV</Button>}
                >
                  <DonutChart
                    data={r.statuses.filter((s) => s.order_count).map((s) => ({ label: humanize(s.status), value: s.order_count, color: STATUS_COLORS[s.status] }))}
                    centerValue={formatNumber(r.orders.length)}
                    centerLabel="orders"
                  />
                </Card>
              </div>
            </>
          )}

          {tab === 'reservations' && (
            <>
              <div className="grid grid--4">
                <StatCard label="Reservations" value={r.reservations.length} delta={change(r.reservations.length, r.prevReservations.length)} />
                <StatCard label="Covers" value={covers} hint="Guests booked, excluding cancellations" />
                <StatCard label="Completed" value={resStatus('completed')} hint={`${resStatus('confirmed')} confirmed upcoming`} />
                <StatCard label="Cancellation rate" value={formatPercent(r.reservations.length ? resStatus('cancelled') / r.reservations.length : 0, 1)} hint={`${resStatus('cancelled')} cancelled`} />
              </div>
              <div className="dash-grid">
                <Card title="Busiest days" subtitle="Bookings by day of week">
                  <BarChart data={weekday} color="var(--chart-2)" />
                </Card>
                <Card
                  title="Status breakdown"
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => exportCsv(r.reservations.map((x) => ({ id: x.id, date: x.reservation_date, start: x.start_time, party_size: x.party_size, table: x.table_number, status: x.status })), 'reservations')}>CSV</Button>}
                >
                  <DonutChart
                    data={['pending', 'confirmed', 'completed', 'cancelled'].map((s, i) => ({ label: humanize(s), value: resStatus(s), color: ['var(--color-warning)', 'var(--chart-2)', 'var(--color-success)', 'var(--color-danger)'][i] }))}
                    centerValue={r.reservations.length}
                    centerLabel="bookings"
                  />
                </Card>
              </div>
            </>
          )}

          {tab === 'inventory' && (
            <>
              <div className="grid grid--4">
                <StatCard label="Active items" value={r.inventory.filter((i) => i.is_active).length} />
                <StatCard label="Low or out" value={r.inventory.filter((i) => ['low', 'out'].includes(i.status)).length} />
                <StatCard label="Movements" value={r.movements.length} hint="In the selected period" />
                <StatCard label="Waste entries" value={r.movements.filter((m) => m.movement_type === 'waste').length} hint="Spoilage and breakage" />
              </div>
              <Card
                flush
                title="Stock summary"
                action={<Button variant="secondary" size="sm" icon="download" onClick={() => exportCsv(r.inventory.map((i) => ({ item: i.name, unit: i.unit, on_hand: i.balance.toFixed(3), status: i.status })), 'inventory')}>CSV</Button>}
              >
                <DataTable
                  caption="Stock summary"
                  rows={r.inventory}
                  columns={[
                    { key: 'name', header: 'Item', primary: true, render: (i) => <span className="strong">{i.name}</span> },
                    { key: 'balance', header: 'On hand', align: 'right', render: (i) => `${formatNumber(i.balance, 2)} ${i.unit}` },
                    {
                      key: 'in',
                      header: 'Received',
                      align: 'right',
                      render: (i) => formatNumber(r.movements.filter((m) => m.item_id === i.id && toNumber(m.quantity_delta) > 0).reduce((s, m) => s + toNumber(m.quantity_delta), 0), 2),
                    },
                    {
                      key: 'out',
                      header: 'Used & wasted',
                      align: 'right',
                      render: (i) => formatNumber(-r.movements.filter((m) => m.item_id === i.id && toNumber(m.quantity_delta) < 0).reduce((s, m) => s + toNumber(m.quantity_delta), 0), 2),
                    },
                    { key: 'status', header: 'Status', render: (i) => <StatusBadge status={i.status} /> },
                  ]}
                />
              </Card>
            </>
          )}
        </div>
      </Card>
    </>
  )
}
