import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Badge, ButtonLink, Card, EmptyState, Icon, ProgressBar, StatCard, StatusBadge } from '../../../components/ui'
import { RankedBars, TrendChart } from '../../../components/charts/Charts'
import { useWorkspace } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import {
  useInventory,
  useOrders,
  useRecentActivity,
  useRecentOrders,
  useSalesReport,
  useTables,
  useUpcomingReservations,
} from '../../../data/gateway'
import { change, reservationName } from '../../../data/selectors'
import { addDays, formatMoney, formatNumber, formatRelative, formatShortDate, formatTime, fullName, toISODate, today } from '../../../utils/format'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

export default function Overview() {
  const { db, user } = useData()
  const { rid, restaurant, can, allowed } = useWorkspace()
  // Sales figures come from the reports/analytics API and audit events from the audit API;
  // both are owner/manager only, so staff get an operational dashboard instead.
  const insights = allowed('viewReports')
  const auditVisible = allowed('viewAudit')

  const range = useMemo(
    () => ({
      start: toISODate(addDays(new Date(), -29)),
      end: today(),
      previous: { start: toISODate(addDays(new Date(), -59)), end: toISODate(addDays(new Date(), -30)) },
    }),
    [],
  )
  const sales = useSalesReport(rid, range, 'day', { enabled: insights })
  const todayQuery = useOrders(rid, { date_from: range.end, date_to: range.end })
  const tables = useTables(rid).data ?? []
  const upcoming = useUpcomingReservations(rid).data ?? []
  const recent = useRecentOrders(rid, 6).data ?? []
  const inventory = useInventory(rid).data?.items ?? []
  const activity = useRecentActivity(rid, 6, { enabled: auditVisible }).data ?? []

  const todays = todayQuery.data ?? []
  const reservationsToday = upcoming.filter((r) => r.reservation_date === range.end)
  const data = {
    perf: sales.data?.perf,
    prevPerf: sales.data?.prev,
    todayRevenue: todays.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + Number(o.total), 0),
    todayOrders: todays.length,
    trend: (sales.data?.trend ?? []).map((r) => ({ label: formatShortDate(r.period), gross_sales: r.gross_sales, paid_amount: r.paid_amount })),
    top: [...(sales.data?.items ?? [])].sort((a, b) => b.quantity_sold - a.quantity_sold).slice(0, 5),
    recent,
    upcoming: upcoming.slice(0, 5),
    reservationsToday,
    guestsToday: reservationsToday.reduce((s, r) => s + r.party_size, 0),
    seated: tables.filter((t) => t.status === 'occupied').length,
    usable: tables.filter((t) => t.status !== 'inactive').length,
    lowStock: inventory.filter((i) => i.status === 'low' || i.status === 'out'),
    activity,
  }

  const occupancy = data.usable ? data.seated / data.usable : 0

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <p className="row text-sm text-muted" style={{ '--gap': '8px' }}>
            <span className="live-dot" aria-hidden /> {restaurant.name} · {new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}
          </p>
          <h1 className="greeting" style={{ marginTop: 6 }}>
            {greeting()}, {user.first_name || fullName(user)}
          </h1>
        </div>
        <div className="page-header__actions">
          <ButtonLink to="/app/reservations" variant="secondary" icon="calendar">
            Reservations
          </ButtonLink>
          <ButtonLink to="/app/orders?new=1" icon="plus">
            New order
          </ButtonLink>
        </div>
      </div>

      <div className="grid grid--4">
        {insights ? (
          <>
            <StatCard
              label="Revenue · 30 days"
              icon="wallet"
              value={data.perf ? formatMoney(data.perf.gross_sales, { compact: data.perf.gross_sales > 99999 }) : '—'}
              delta={data.perf ? change(data.perf.gross_sales, data.prevPerf.gross_sales) : undefined}
            />
            <StatCard
              label="Orders · 30 days"
              icon="receipt"
              value={data.perf ? formatNumber(data.perf.total_orders) : '—'}
              delta={data.perf ? change(data.perf.total_orders, data.prevPerf.total_orders) : undefined}
            />
          </>
        ) : (
          <StatCard label="Orders today" icon="receipt" value={formatNumber(data.todayOrders)} hint="Open Orders to work the queue" />
        )}
        <StatCard label="Reservations today" icon="calendar" value={formatNumber(data.reservationsToday.length)} hint={`${data.guestsToday} guests expected`} />
        <div className="card stat">
          <div className="stat__top">
            <span>Table occupancy</span>
            <span className="stat__icon">
              <Icon name="table" />
            </span>
          </div>
          <div className="stat__value">{Math.round(occupancy * 100)}%</div>
          <ProgressBar value={occupancy * 100} label="Table occupancy" tone={occupancy > 0.85 ? 'warning' : undefined} />
          <div className="stat__meta">
            {data.seated} of {data.usable} tables seated now
          </div>
        </div>
      </div>

      {insights && sales.error && (
        <Alert tone="warning" title="Sales figures could not be loaded">
          {sales.error.message}
        </Alert>
      )}
      {insights && data.perf && (
      <div className="dash-grid">
        <Card
          title="Revenue"
          subtitle={`Last 30 days · average order ${formatMoney(data.perf.average_order_value)}`}
          action={
            can('manager') && (
              <ButtonLink to="/app/analytics" variant="tertiary" size="sm" trailingIcon="arrowRight">
                Analytics
              </ButtonLink>
            )
          }
        >
          <TrendChart
            data={data.trend}
            series={[
              { key: 'gross_sales', label: 'Gross sales', color: 'var(--chart-1)' },
              { key: 'paid_amount', label: 'Collected', color: 'var(--chart-2)' },
            ]}
            formatValue={(v) => formatMoney(v)}
            formatAxis={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
        <Card title="Popular dishes" subtitle="By quantity sold, last 30 days">
          {data.top.length ? (
            <RankedBars data={data.top.map((t) => ({ label: t.item_name, value: t.quantity_sold, hint: `${formatMoney(t.gross_sales)} revenue` }))} formatValue={(v) => `${v} sold`} />
          ) : (
            <EmptyState icon="utensils" title="No sales yet" />
          )}
        </Card>
      </div>
      )}

      <div className="dash-grid">
        <Card
          title="Recent orders"
          subtitle={insights ? `${data.todayOrders} orders today · ${formatMoney(data.todayRevenue)}` : `${data.todayOrders} orders today`}
          action={
            <ButtonLink to="/app/orders" variant="tertiary" size="sm" trailingIcon="arrowRight">
              All orders
            </ButtonLink>
          }
        >
          <div>
            {data.recent.map((o) => (
              <Link key={o.id} to={`/app/orders/${o.id}`} className="list-row">
                <span className="stat__icon">
                  <Icon name="receipt" />
                </span>
                <div className="spacer" style={{ minWidth: 0 }}>
                  <p className="list-row__title">
                    Order #{o.id} {o.table_id && <span className="text-subtle">· Table {tables.find((t) => t.id === o.table_id)?.table_number}</span>}
                  </p>
                  <p className="list-row__meta truncate">{o.items.map((i) => `${i.quantity}× ${i.item_name}`).join(', ')}</p>
                </div>
                <div className="stack" style={{ '--gap': '4px', alignItems: 'flex-end' }}>
                  <span className="price">{formatMoney(o.total)}</span>
                  <StatusBadge status={o.status} />
                </div>
              </Link>
            ))}
          </div>
        </Card>
        <Card
          title="Upcoming reservations"
          action={
            <ButtonLink to="/app/reservations" variant="tertiary" size="sm" trailingIcon="arrowRight">
              View all
            </ButtonLink>
          }
        >
          {data.upcoming.length ? (
            data.upcoming.map((r) => (
              <div key={r.id} className="list-row">
                <span className="time-chip">
                  {formatTime(r.start_time)}
                  <span className="text-subtle" style={{ fontWeight: 500 }}>
                    {r.reservation_date === today() ? 'Today' : formatShortDate(r.reservation_date)}
                  </span>
                </span>
                <div className="spacer">
                  <p className="list-row__title">{reservationName(db, r)}</p>
                  <p className="list-row__meta">
                    {r.party_size} guests · Table {r.table_number}
                  </p>
                </div>
                <StatusBadge status={r.status} />
              </div>
            ))
          ) : (
            <EmptyState icon="calendar" title="No upcoming reservations" />
          )}
        </Card>
      </div>

      <div className="dash-grid">
        {auditVisible && (
        <Card title="Business activity" subtitle="Latest actions by your team">
          {data.activity.map((e) => (
            <div key={e.id} className="list-row">
              <span className="stat__icon">
                <Icon name="activity" />
              </span>
              <div className="spacer">
                <p className="text-sm">
                  <span className="strong">{fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })}</span>{' '}
                  <span className="text-muted">{e.action.replace(/_/g, ' ')}</span>
                </p>
                <p className="list-row__meta">{formatRelative(e.created_at)}</p>
              </div>
            </div>
          ))}
        </Card>
        )}
        <Card
          title="Inventory alerts"
          action={
            data.lowStock.length > 0 && <Badge tone="warning">{data.lowStock.length} items</Badge>
          }
        >
          {data.lowStock.length ? (
            data.lowStock.slice(0, 5).map((i) => (
              <Link key={i.id} to={`/app/inventory/${i.id}`} className="list-row">
                <div className="spacer">
                  <p className="list-row__title">{i.name}</p>
                  <p className="list-row__meta">
                    {formatNumber(i.balance, 2)} {i.unit} left
                  </p>
                </div>
                <StatusBadge status={i.status} />
              </Link>
            ))
          ) : (
            <EmptyState icon="package" title="Stock levels look healthy" />
          )}
        </Card>
      </div>
    </div>
  )
}
