import { useMemo } from 'react'
import { Card, PageHeader, StatCard } from '../../../components/ui'
import { BarChart, DonutChart, RankedBars } from '../../../components/charts/Charts'
import { DateRangeFilter, useDateRange } from '../../../components/DateRange'
import { useData } from '../../../data/store'
import { change, ordersInRange, performance } from '../../../data/selectors'
import { formatMoney, formatNumber, formatShortDate, parseDate, toISODate, addDays } from '../../../utils/format'

export default function PlatformAnalytics() {
  const { db, version } = useData()
  const range = useDateRange('30d')
  const a = useMemo(() => {
    const orders = ordersInRange(db, null, range.start, range.end).filter((o) => o.status !== 'cancelled')
    const prev = ordersInRange(db, null, range.previous.start, range.previous.end)
    const days = []
    for (let d = parseDate(range.start); d <= parseDate(range.end); d = addDays(d, 1)) days.push(toISODate(d))
    const cuisines = new Map()
    orders.forEach((o) => {
      const c = db.restaurants.find((r) => r.id === o.restaurant_id)?.listing?.cuisine ?? 'Other'
      cuisines.set(c, (cuisines.get(c) ?? 0) + 1)
    })
    return {
      perf: performance(db, orders),
      prevPerf: performance(db, prev),
      daily: days.map((d) => ({ label: formatShortDate(d), value: orders.filter((o) => o.created_at.slice(0, 10) === d).length })),
      leaders: db.restaurants
        .map((r) => ({ label: r.name, value: orders.filter((o) => o.restaurant_id === r.id).reduce((s, o) => s + Number(o.total), 0) }))
        .filter((x) => x.value)
        .sort((x, y) => y.value - x.value)
        .slice(0, 6),
      cuisines: [...cuisines.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5),
      reservations: db.reservations.filter((r) => r.reservation_date >= range.start && r.reservation_date <= range.end && r.status !== 'cancelled').length,
      activeCustomers: new Set(orders.map((o) => o.customer_id).filter(Boolean)).size,
    }
  }, [db, version, range.start, range.end, range.previous.start, range.previous.end]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title="Platform analytics" description="Usage and growth across all restaurants." actions={<DateRangeFilter range={range} />} />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Orders" icon="receipt" value={formatNumber(a.perf.total_orders)} delta={change(a.perf.total_orders, a.prevPerf.total_orders)} />
        <StatCard label="Gross order value" icon="wallet" value={formatMoney(a.perf.gross_sales, { compact: true })} delta={change(a.perf.gross_sales, a.prevPerf.gross_sales)} />
        <StatCard label="Reservations" icon="calendar" value={formatNumber(a.reservations)} hint="Excluding cancellations" />
        <StatCard label="Ordering customers" icon="users" value={formatNumber(a.activeCustomers)} hint="Known customers who ordered" />
      </div>
      <div className="stack">
        <Card title="Orders per day">
          <BarChart data={a.daily} color="var(--chart-2)" />
        </Card>
        <div className="dash-grid">
          <Card title="Top restaurants by order value">
            <RankedBars data={a.leaders} formatValue={(v) => formatMoney(v, { compact: true })} color="var(--chart-2)" />
          </Card>
          <Card title="Orders by cuisine">
            <DonutChart data={a.cuisines.map(([label, value], i) => ({ label, value, color: `var(--chart-${i + 1})` }))} centerValue={formatNumber(a.perf.total_orders)} centerLabel="orders" />
          </Card>
        </div>
      </div>
    </>
  )
}
