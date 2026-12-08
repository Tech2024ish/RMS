import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Badge, ButtonLink, Card, Icon, PageHeader, StatCard, StatusBadge } from '../../../components/ui'
import { BarChart, TrendChart } from '../../../components/charts/Charts'
import { useData } from '../../../data/store'
import { change, ordersInRange, performance } from '../../../data/selectors'
import { addDays, formatDate, formatMoney, formatNumber, formatRelative, formatShortDate, fullName, humanize, toISODate, today } from '../../../utils/format'

export default function Overview() {
  const { db, version } = useData()

  const d = useMemo(() => {
    const end = today()
    const start = toISODate(addDays(new Date(), -29))
    const orders = ordersInRange(db, null, start, end)
    const prev = ordersInRange(db, null, toISODate(addDays(new Date(), -59)), toISODate(addDays(new Date(), -30)))
    const perf = performance(db, orders)
    const prevPerf = performance(db, prev)
    const byDay = Array.from({ length: 30 }, (_, i) => {
      const day = toISODate(addDays(new Date(), i - 29))
      const rows = orders.filter((o) => o.created_at.slice(0, 10) === day && o.status !== 'cancelled')
      return { label: formatShortDate(day), orders: rows.length, gross: rows.reduce((s, o) => s + Number(o.total), 0) }
    })
    const months = Array.from({ length: 8 }, (_, i) => {
      const m = new Date()
      m.setMonth(m.getMonth() - (7 - i), 1)
      const key = toISODate(m).slice(0, 7)
      return {
        label: formatDate(m, { month: 'short' }),
        value: db.users.filter((u) => u.date_joined.slice(0, 7) === key).length + db.restaurants.filter((r) => r.created_at.slice(0, 7) === key).length,
      }
    })
    return {
      perf,
      prevPerf,
      byDay,
      months,
      customers: db.users.filter((u) => u.kind === 'customer'),
      businesses: db.users.filter((u) => u.kind === 'business'),
      activeRestaurants: db.restaurants.filter((r) => r.is_active && r.review_state === 'approved'),
      pending: db.restaurants.filter((r) => r.review_state === 'pending_review'),
      security: db.security.filter((e) => !e.resolved),
      activity: db.audit.slice(0, 7),
    }
  }, [db, version]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <PageHeader title="Platform overview" description="Health and growth across every restaurant on RMS." actions={<ButtonLink to="/admin/financial-reports" variant="secondary" icon="download">Reports</ButtonLink>} />

      {d.security.some((e) => e.severity === 'high') && (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="danger" title={`${d.security.filter((e) => e.severity === 'high').length} high-severity security alerts need review`}>
            <Link to="/admin/security" style={{ textDecoration: 'underline' }}>Open security events</Link>
          </Alert>
        </div>
      )}

      <div className="grid grid--4" style={{ marginBottom: 16 }}>
        <StatCard label="Registered restaurants" icon="store" value={db.restaurants.length} hint={`${d.activeRestaurants.length} live · ${d.pending.length} in review`} />
        <StatCard label="Business accounts" icon="building" value={d.businesses.length} hint={`${db.memberships.length} memberships`} />
        <StatCard label="Customers" icon="users" value={formatNumber(d.customers.length)} hint={`${d.customers.filter((u) => !u.is_active).length} deactivated`} />
        <StatCard label="Orders · 30 days" icon="receipt" value={formatNumber(d.perf.total_orders)} delta={change(d.perf.total_orders, d.prevPerf.total_orders)} />
      </div>
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Gross order value · 30 days" icon="wallet" value={formatMoney(d.perf.gross_sales, { compact: true })} delta={change(d.perf.gross_sales, d.prevPerf.gross_sales)} />
        <StatCard label="Payments recorded" icon="card" value={formatMoney(d.perf.amount_collected, { compact: true })} hint="Across all restaurants" />
        <StatCard label="Outstanding" icon="alert" value={formatMoney(d.perf.outstanding_amount, { compact: true })} hint={`${d.perf.unpaid_order_count} unpaid orders`} />
        <StatCard label="Open security alerts" icon="shield" value={d.security.length} hint="Unresolved events" />
      </div>

      <div className="dash-grid" style={{ marginBottom: 16 }}>
        <Card title="Platform order volume" subtitle="Gross order value per day, last 30 days">
          <TrendChart
            data={d.byDay.map((x) => ({ label: x.label, gross: x.gross }))}
            series={[{ key: 'gross', label: 'Gross order value', color: 'var(--chart-2)' }]}
            formatValue={(v) => formatMoney(v)}
            formatAxis={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
        <Card title="Registration trend" subtitle="New accounts and restaurants per month">
          <BarChart data={d.months} color="var(--chart-1)" />
        </Card>
      </div>

      <div className="dash-grid">
        <Card title="Registration review queue" action={<ButtonLink to="/admin/restaurants?state=pending_review" variant="tertiary" size="sm" trailingIcon="arrowRight">Review all</ButtonLink>}>
          {d.pending.length ? (
            d.pending.map((r) => (
              <Link key={r.id} to={`/admin/restaurants/${r.id}`} className="list-row">
                <span className="stat__icon">
                  <Icon name="store" />
                </span>
                <div className="spacer">
                  <p className="list-row__title">{r.name}</p>
                  <p className="list-row__meta">
                    {r.address} · submitted {formatRelative(r.created_at)}
                  </p>
                </div>
                <StatusBadge status="pending_review" />
              </Link>
            ))
          ) : (
            <p className="text-sm text-muted">No restaurants waiting for review.</p>
          )}
          <h3 className="card__title" style={{ margin: '24px 0 4px' }}>System activity</h3>
          {d.activity.map((e) => (
            <div key={e.id} className="list-row">
              <span className="spacer text-sm">
                <span className="strong">{fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })}</span> <span className="text-muted">{humanize(e.action).toLowerCase()}</span>
              </span>
              <span className="list-row__meta">{formatRelative(e.created_at)}</span>
            </div>
          ))}
        </Card>
        <Card title="Security alerts" action={<Badge tone={d.security.length ? 'danger' : 'success'}>{d.security.length} open</Badge>}>
          {d.security.length ? (
            d.security.map((e) => (
              <Link key={e.id} to="/admin/security" className="list-row" style={{ alignItems: 'flex-start' }}>
                <StatusBadge status={e.severity === 'low' ? 'minor' : e.severity} />
                <div className="spacer">
                  <p className="text-sm">{e.summary}</p>
                  <p className="list-row__meta">
                    {e.ip_address} · {formatRelative(e.created_at)}
                  </p>
                </div>
              </Link>
            ))
          ) : (
            <p className="text-sm text-muted">No open alerts.</p>
          )}
        </Card>
      </div>
    </>
  )
}
