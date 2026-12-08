import { useMemo } from 'react'
import { Card, PageHeader, StatCard } from '../../../components/ui'
import { BarChart, RankedBars, TrendChart } from '../../../components/charts/Charts'
import { DateRangeFilter, useDateRange } from '../../../components/DateRange'
import { useWorkspace } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { change, itemSales, ordersInRange, performance, salesTrend } from '../../../data/selectors'
import { formatMoney, formatNumber, formatPercent, formatShortDate, formatTime, toNumber } from '../../../utils/format'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const HOURS = [12, 13, 14, 18, 19, 20, 21, 22]

export default function Analytics() {
  const { db, version } = useData()
  const { rid } = useWorkspace()
  const range = useDateRange('30d')

  const a = useMemo(() => {
    const orders = ordersInRange(db, rid, range.start, range.end).filter((o) => o.status !== 'cancelled')
    const prevOrders = ordersInRange(db, rid, range.previous.start, range.previous.end)
    const trend = salesTrend(db, orders, range.start, range.end)
    const heat = DAYS.map((_, d) =>
      HOURS.map((h) => orders.filter((o) => {
        const t = new Date(o.created_at)
        return (t.getDay() + 6) % 7 === d && t.getHours() === h
      }).length),
    )
    const hourly = HOURS.map((h) => ({ label: formatTime(`${h}:00`), value: orders.filter((o) => new Date(o.created_at).getHours() === h).reduce((s, o) => s + toNumber(o.total), 0) }))
    const repeat = (() => {
      const counts = new Map()
      orders.forEach((o) => o.customer_id && counts.set(o.customer_id, (counts.get(o.customer_id) ?? 0) + 1))
      const known = [...counts.values()]
      return known.length ? known.filter((c) => c > 1).length / known.length : 0
    })()
    return { perf: performance(db, orders), prev: performance(db, prevOrders), trend, items: itemSales(orders), heat, hourly, repeat }
  }, [db, version, rid, range.start, range.end, range.previous.start, range.previous.end]) // eslint-disable-line react-hooks/exhaustive-deps

  const heatMax = Math.max(1, ...a.heat.flat())
  const bestDay = a.trend.reduce((best, t) => (t.gross_sales > (best?.gross_sales ?? -1) ? t : best), null)

  return (
    <>
      <PageHeader title="Analytics" description="Patterns behind the numbers: when guests come, what they order, and how that is changing." actions={<DateRangeFilter range={range} />} />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Revenue" icon="wallet" value={formatMoney(a.perf.gross_sales)} delta={change(a.perf.gross_sales, a.prev.gross_sales)} />
        <StatCard label="Average order value" icon="receipt" value={formatMoney(a.perf.average_order_value)} delta={change(a.perf.average_order_value, a.prev.average_order_value)} />
        <StatCard label="Best day" icon="star" value={bestDay ? formatShortDate(bestDay.period) : '—'} hint={bestDay ? `${formatMoney(bestDay.gross_sales)} in ${bestDay.order_count} orders` : ''} />
        <StatCard label="Returning guests" icon="users" value={formatPercent(a.repeat)} hint="Known customers with 2+ orders" />
      </div>

      <div className="stack" style={{ '--gap': '16px' }}>
        <Card title="Daily revenue" subtitle="Gross sales against amounts collected">
          <TrendChart
            data={a.trend.map((t) => ({ label: formatShortDate(t.period), gross_sales: t.gross_sales, paid_amount: t.paid_amount }))}
            series={[
              { key: 'gross_sales', label: 'Gross sales', color: 'var(--chart-1)' },
              { key: 'paid_amount', label: 'Collected', color: 'var(--chart-2)' },
            ]}
            formatValue={(v) => formatMoney(v)}
            formatAxis={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
        <div className="dash-grid">
          <Card title="When orders come in" subtitle="Orders by weekday and hour">
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 460 }}>
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Day</span>
                    </th>
                    {HOURS.map((h) => (
                      <th key={h} scope="col" style={{ textAlign: 'center' }}>
                        {formatTime(`${h}:00`).replace(':00', '')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {DAYS.map((d, i) => (
                    <tr key={d}>
                      <th scope="row" style={{ background: 'transparent' }}>
                        {d}
                      </th>
                      {a.heat[i].map((v, j) => (
                        <td key={j} style={{ padding: 3 }}>
                          <div
                            title={`${d} ${formatTime(`${HOURS[j]}:00`)}: ${v} orders`}
                            style={{
                              height: 30,
                              borderRadius: 6,
                              background: `color-mix(in srgb, var(--chart-1) ${Math.round((v / heatMax) * 85) + 5}%, var(--color-surface))`,
                              color: v / heatMax > 0.55 ? '#fff' : 'var(--color-fg-muted)',
                              display: 'grid',
                              placeItems: 'center',
                              fontSize: 11,
                              fontWeight: 600,
                            }}
                          >
                            {v}
                          </div>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Top dishes" subtitle="By revenue">
            <RankedBars
              data={[...a.items].sort((x, y) => y.gross_sales - x.gross_sales).slice(0, 6).map((i) => ({ label: i.item_name, value: i.gross_sales, hint: `${formatNumber(i.quantity_sold)} sold` }))}
              formatValue={(v) => formatMoney(v)}
            />
          </Card>
        </div>
        <Card title="Revenue by hour of day">
          <BarChart data={a.hourly} color="var(--chart-2)" formatValue={(v) => formatMoney(v, { compact: true })} />
        </Card>
      </div>
    </>
  )
}
