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
import { formatMoney, formatNumber, formatPercent, formatShortDate, parseDate, toNumber, weekdayName } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { statusLabel } from '../../../components/ui'
import { paymentMethodLabel } from '../../../data/selectors'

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
  const { t, k } = useT('business.reports')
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
    toast.success(k('exportReady'), k('rowsDownloaded', { count: rows.length }))
  }

  /** Server-side CSV (the authoritative figures; each export is recorded in the audit log). */
  const serverExport = (report, extra = {}) =>
    attempt(() => actions.exportReport(rid, report, { start_date: range.start, end_date: range.end, ...extra }), { toast, success: k('exportDownloaded') })

  const resStatus = (s) => r.reservations.filter((x) => x.status === s).length
  const covers = r.reservations.filter((x) => x.status !== 'cancelled').reduce((s, x) => s + x.party_size, 0)
  const weekday = Array.from({ length: 7 }, (_, i) => {
    const day = (i + 1) % 7
    return {
      label: weekdayName(i, 'short'),
      value: r.reservations.filter((x) => x.status !== 'cancelled' && parseDate(x.reservation_date).getDay() === day).length,
    }
  })

  return (
    <>
      <PageHeader
        title={t('business.nav.reports')}
        description={k('description')}
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={() => serverExport('reports/financial-summary')}>
              {k('financialSummary')}
            </Button>
            <Button variant="secondary" icon="download" onClick={() => serverExport('reports/outstanding-payments')}>
              {k('unpaidOrders')}
            </Button>
            <DateRangeFilter range={range} />
          </>
        }
      />
      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label={k('report')}
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'revenue', label: t('business.overview.revenue') },
              { value: 'orders', label: t('business.nav.orders') },
              { value: 'reservations', label: t('business.nav.reservations') },
              { value: 'inventory', label: t('business.nav.inventory') },
            ]}
          />
        </div>
        <div style={{ padding: 20 }} className="stack">
          <p className="text-sm text-muted">
            {range.label} · {k('comparedWith', { start: formatShortDate(range.previous.start), end: formatShortDate(range.previous.end) })}
          </p>

          {tab === 'revenue' && (
            <>
              <div className="grid grid--4">
                <StatCard label={t('business.overview.grossSales')} value={formatMoney(r.perf.gross_sales)} delta={change(r.perf.gross_sales, r.prev.gross_sales)} />
                <StatCard label={t('business.overview.collected')} value={formatMoney(r.perf.amount_collected)} delta={change(r.perf.amount_collected, r.prev.amount_collected)} />
                <StatCard label={t('business.orderDetail.outstanding')} value={formatMoney(r.perf.outstanding_amount)} hint={k('ordersCount', { count: r.perf.unpaid_order_count + r.perf.partially_paid_order_count })} />
                <StatCard label={k('averageOrder')} value={formatMoney(r.perf.average_order_value)} delta={change(r.perf.average_order_value, r.prev.average_order_value)} />
              </div>
              <Card
                title={k('salesTrend')}
                action={
                  <div className="row">
                    <SegmentedControl
                      label={k('groupBy')}
                      value={grouping}
                      onChange={setGrouping}
                      options={[
                        { value: 'day', label: k('day') },
                        { value: 'week', label: k('week') },
                        { value: 'month', label: k('month') },
                      ]}
                    />
                    <Button variant="secondary" size="sm" icon="download" onClick={() => serverExport('analytics/sales-trends', { group_by: grouping })}>
                      CSV
                    </Button>
                  </div>
                }
              >
                <TrendChart
                  data={r.trend.map((p) => ({ label: formatShortDate(p.period), gross_sales: p.gross_sales, paid_amount: p.paid_amount }))}
                  series={[
                    { key: 'gross_sales', label: t('business.overview.grossSales'), color: 'var(--chart-1)' },
                    { key: 'paid_amount', label: t('business.overview.collected'), color: 'var(--chart-2)' },
                  ]}
                  formatValue={(v) => formatMoney(v)}
                  formatAxis={(v) => formatMoney(v, { compact: true })}
                />
              </Card>
              <div className="dash-grid">
                <Card
                  flush
                  title={k('revenueByDish')}
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => exportCsv(r.items.map((i) => ({ item: i.item_name, quantity_sold: i.quantity_sold, orders: i.order_count, gross_sales: i.gross_sales.toFixed(2) })), 'revenue-by-menu-item')}>CSV</Button>}
                >
                  <DataTable
                    caption={k('revenueByDish')}
                    rowKey="item_name"
                    rows={[...r.items].sort((a, b) => b.gross_sales - a.gross_sales).slice(0, 10)}
                    columns={[
                      { key: 'item_name', header: k('col.dish'), primary: true, render: (i) => <span className="strong">{i.item_name}</span> },
                      { key: 'quantity_sold', header: k('col.sold'), align: 'right' },
                      { key: 'order_count', header: t('business.nav.orders'), align: 'right', mobile: false },
                      { key: 'gross_sales', header: t('business.overview.revenue'), align: 'right', render: (i) => formatMoney(i.gross_sales) },
                      { key: 'share', header: k('col.share'), align: 'right', render: (i) => formatPercent(r.perf.gross_sales ? i.gross_sales / r.perf.gross_sales : 0, 1) },
                    ]}
                  />
                </Card>
                <Card
                  title={t('business.payments.methods')}
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => serverExport('reports/payment-methods')}>CSV</Button>}
                >
                  <DonutChart
                    data={r.methods.map((m, i) => ({ label: paymentMethodLabel(m.payment_method), value: m.total_amount_paid, color: `var(--chart-${i + 1})` }))}
                    centerValue={formatMoney(r.perf.amount_collected, { compact: true })}
                    centerLabel={t('business.payments.collectedShort')}
                    formatValue={(v) => formatMoney(v, { compact: true })}
                  />
                </Card>
              </div>
            </>
          )}

          {tab === 'orders' && (
            <>
              <div className="grid grid--4">
                <StatCard label={t('business.nav.orders')} value={formatNumber(r.perf.total_orders)} delta={change(r.perf.total_orders, r.prev.total_orders)} />
                <StatCard label={statusLabel('cancelled')} value={formatNumber(r.perf.cancelled_orders)} hint={k('cancellationRateOf', { rate: formatPercent(r.orders.length ? r.perf.cancelled_orders / r.orders.length : 0, 1) })} />
                <StatCard label={k('fullyPaid')} value={formatNumber(r.perf.paid_order_count)} hint={k('fullyPaidHint')} />
                <StatCard label={k('itemsPerOrder')} value={formatNumber(r.perf.total_orders ? r.items.reduce((s, i) => s + i.quantity_sold, 0) / r.perf.total_orders : 0, 1)} hint={k('basketSize')} />
              </div>
              <div className="dash-grid">
                <Card title={k('ordersOverTime')}>
                  <BarChart data={r.trend.map((p) => ({ label: formatShortDate(p.period), value: p.order_count }))} />
                </Card>
                <Card
                  title={k('orderStatuses')}
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => serverExport('reports/order-statuses')}>CSV</Button>}
                >
                  <DonutChart
                    data={r.statuses.filter((s) => s.order_count).map((s) => ({ label: statusLabel(s.status), value: s.order_count, color: STATUS_COLORS[s.status] }))}
                    centerValue={formatNumber(r.orders.length)}
                    centerLabel={k('ordersShort')}
                  />
                </Card>
              </div>
            </>
          )}

          {tab === 'reservations' && (
            <>
              <div className="grid grid--4">
                <StatCard label={t('business.nav.reservations')} value={r.reservations.length} delta={change(r.reservations.length, r.prevReservations.length)} />
                <StatCard label={k('covers')} value={covers} hint={k('coversHint')} />
                <StatCard label={statusLabel('completed')} value={resStatus('completed')} hint={k('confirmedUpcoming', { count: resStatus('confirmed') })} />
                <StatCard label={k('cancellationRate')} value={formatPercent(r.reservations.length ? resStatus('cancelled') / r.reservations.length : 0, 1)} hint={t('business.orders.cancelledCount', { count: resStatus('cancelled') })} />
              </div>
              <div className="dash-grid">
                <Card title={k('busiestDays')} subtitle={k('busiestSubtitle')}>
                  <BarChart data={weekday} color="var(--chart-2)" />
                </Card>
                <Card
                  title={k('statusBreakdown')}
                  action={<Button variant="secondary" size="sm" icon="download" onClick={() => exportCsv(r.reservations.map((x) => ({ id: x.id, date: x.reservation_date, start: x.start_time, party_size: x.party_size, table: x.table_number, status: x.status })), 'reservations')}>CSV</Button>}
                >
                  <DonutChart
                    data={['pending', 'confirmed', 'completed', 'cancelled'].map((s, i) => ({ label: statusLabel(s), value: resStatus(s), color: ['var(--color-warning)', 'var(--chart-2)', 'var(--color-success)', 'var(--color-danger)'][i] }))}
                    centerValue={r.reservations.length}
                    centerLabel={k('bookingsShort')}
                  />
                </Card>
              </div>
            </>
          )}

          {tab === 'inventory' && (
            <>
              <div className="grid grid--4">
                <StatCard label={t('business.inventory.activeItems')} value={r.inventory.filter((i) => i.is_active).length} />
                <StatCard label={k('lowOrOut')} value={r.inventory.filter((i) => ['low', 'out'].includes(i.status)).length} />
                <StatCard label={t('business.inventoryItem.movements')} value={r.movements.length} hint={k('inPeriod')} />
                <StatCard label={k('wasteEntries')} value={r.movements.filter((m) => m.movement_type === 'waste').length} hint={k('wasteHint')} />
              </div>
              <Card
                flush
                title={k('stockSummary')}
                action={<Button variant="secondary" size="sm" icon="download" onClick={() => exportCsv(r.inventory.map((i) => ({ item: i.name, unit: i.unit, on_hand: i.balance.toFixed(3), status: i.status })), 'inventory')}>CSV</Button>}
              >
                <DataTable
                  caption={k('stockSummary')}
                  rows={r.inventory}
                  columns={[
                    { key: 'name', header: t('business.inventory.col.item'), primary: true, render: (i) => <span className="strong">{i.name}</span> },
                    { key: 'balance', header: t('business.inventory.col.onHand'), align: 'right', render: (i) => `${formatNumber(i.balance, 2)} ${i.unit}` },
                    {
                      key: 'in',
                      header: k('col.received'),
                      align: 'right',
                      render: (i) => formatNumber(r.movements.filter((m) => m.item_id === i.id && toNumber(m.quantity_delta) > 0).reduce((s, m) => s + toNumber(m.quantity_delta), 0), 2),
                    },
                    {
                      key: 'out',
                      header: k('col.usedWasted'),
                      align: 'right',
                      render: (i) => formatNumber(-r.movements.filter((m) => m.item_id === i.id && toNumber(m.quantity_delta) < 0).reduce((s, m) => s + toNumber(m.quantity_delta), 0), 2),
                    },
                    { key: 'status', header: t('business.inventory.col.status'), render: (i) => <StatusBadge status={i.status} /> },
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
