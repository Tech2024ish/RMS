import { useMemo, useState } from 'react'
import { Button, Card, DataTable, PageHeader, Pagination, SearchInput, Select, StatCard, StatusBadge, usePagination, useToast } from '../../../components/ui'
import { DonutChart, TrendChart } from '../../../components/charts/Charts'
import { DateRangeFilter, useDateRange } from '../../../components/DateRange'
import { useData } from '../../../data/store'
import { change, methodBreakdown, ordersInRange, PAYMENT_METHODS, paymentMethodLabel, performance, salesTrend } from '../../../data/selectors'
import { useT } from '../../../i18n/I18nProvider'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatMoney, formatPercent, formatShortDate } from '../../../utils/format'

export function Transactions() {
  const { db, version } = useData()
  const { t, k } = useT('admin.finance')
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
        title={k('transactionsTitle')}
        description={k('transactionsDescription')}
        actions={<Button variant="secondary" icon="download" onClick={() => downloadCsv(visible.map((p) => ({ id: p.id, restaurant: name(p.restaurant_id), order: p.order_id, method: p.payment_method, amount: p.amount, reference: p.reference, recorded_at: p.created_at })), `platform-transactions-${range.start}-${range.end}`)}>{t('business.payments.exportCsv')}</Button>}
      />
      <div style={{ marginBottom: 20 }}>
        <DateRangeFilter range={range} />
      </div>
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={t('business.payments.transactions')} icon="receipt" value={visible.length} />
        <StatCard label={k('amountRecorded')} icon="wallet" value={formatMoney(total, { compact: total > 99999 })} />
        <StatCard label={k('averagePayment')} icon="card" value={formatMoney(visible.length ? total / visible.length : 0)} />
        <StatCard label={t('admin.nav.restaurants')} icon="store" value={new Set(visible.map((p) => p.restaurant_id)).size} hint={k('withPayments')} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <Select value={restaurant} onChange={(e) => setRestaurant(e.target.value)} aria-label={t('admin.restaurants.col.restaurant')} style={{ width: 220 }}>
            <option value="">{k('allRestaurants')}</option>
            {db.restaurants.map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </Select>
          <Select value={method} onChange={(e) => setMethod(e.target.value)} aria-label={t('business.payments.method')} style={{ width: 170 }}>
            <option value="">{t('business.payments.allMethods')}</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </Select>
        </div>
        <DataTable
          caption={t('business.payments.transactions')}
          rows={pager.slice}
          columns={[
            { key: 'id', header: t('business.payments.col.payment'), primary: true, render: (p) => <span className="mono">PAY-{p.id}</span> },
            { key: 'restaurant', header: t('admin.restaurants.col.restaurant'), render: (p) => name(p.restaurant_id) },
            { key: 'order', header: t('business.payments.col.order'), render: (p) => `#${p.order_id}` },
            { key: 'method', header: t('business.payments.col.method'), render: (p) => paymentMethodLabel(p.payment_method) },
            { key: 'status', header: t('business.payments.col.status'), mobile: false, render: (p) => <StatusBadge status={p.status} /> },
            { key: 'at', header: t('business.payments.col.recorded'), render: (p) => formatDateTime(p.created_at) },
            { key: 'amount', header: t('business.payments.col.amount'), align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
          ]}
        />
        <Pagination {...pager} />
      </Card>
    </>
  )
}

export function FinancialReports() {
  const { db, version } = useData()
  const { t, k } = useT('admin.finance')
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
    toast.success(k('exported'))
  }

  return (
    <>
      <PageHeader title={k('reportsTitle')} description={k('reportsDescription')} actions={<Button icon="download" onClick={exportAll}>{k('exportSummary')}</Button>} />
      <div style={{ marginBottom: 20 }}>
        <DateRangeFilter range={range} />
      </div>
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={t('admin.overview.gov')} value={formatMoney(r.perf.gross_sales, { compact: true })} delta={change(r.perf.gross_sales, r.prev.gross_sales)} />
        <StatCard label={t('admin.overview.paymentsRecorded')} value={formatMoney(r.perf.amount_collected, { compact: true })} delta={change(r.perf.amount_collected, r.prev.amount_collected)} />
        <StatCard label={t('business.payments.collectionRate')} value={formatPercent(r.perf.gross_sales ? r.perf.amount_collected / r.perf.gross_sales : 0, 1)} />
        <StatCard label={t('business.reports.averageOrder')} value={formatMoney(r.perf.average_order_value)} delta={change(r.perf.average_order_value, r.prev.average_order_value)} />
      </div>
      <div className="dash-grid" style={{ marginBottom: 16 }}>
        <Card title={k('overTime')}>
          <TrendChart
            data={r.trend.map((p) => ({ label: formatShortDate(p.period), gross_sales: p.gross_sales, paid_amount: p.paid_amount }))}
            series={[
              { key: 'gross_sales', label: t('admin.overview.gov'), color: 'var(--chart-2)' },
              { key: 'paid_amount', label: k('recordedPayments'), color: 'var(--chart-3)' },
            ]}
            formatValue={(v) => formatMoney(v)}
            formatAxis={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
        <Card title={t('business.payments.methods')}>
          <DonutChart data={r.methods.map((m, i) => ({ label: paymentMethodLabel(m.payment_method), value: m.total_amount_paid, color: `var(--chart-${i + 1})` }))} centerValue={formatMoney(r.perf.amount_collected, { compact: true })} centerLabel={k('recordedShort')} formatValue={(v) => formatMoney(v, { compact: true })} />
        </Card>
      </div>
      <Card flush title={k('byRestaurant')}>
        <DataTable
          caption={k('byRestaurantCaption')}
          rowKey="name"
          rows={r.byRestaurant.map((x) => ({ ...x, name: x.restaurant.name }))}
          columns={[
            { key: 'name', header: t('admin.restaurants.col.restaurant'), primary: true, render: (x) => <span className="strong">{x.name}</span> },
            { key: 'orders', header: t('business.nav.orders'), align: 'right', render: (x) => x.total_orders },
            { key: 'gross', header: k('col.gross'), align: 'right', render: (x) => formatMoney(x.gross_sales) },
            { key: 'collected', header: k('col.recorded'), align: 'right', render: (x) => formatMoney(x.amount_collected) },
            { key: 'outstanding', header: t('business.orderDetail.outstanding'), align: 'right', render: (x) => formatMoney(x.outstanding_amount) },
            { key: 'aov', header: k('col.aov'), align: 'right', mobile: false, render: (x) => formatMoney(x.average_order_value) },
          ]}
        />
      </Card>
    </>
  )
}
