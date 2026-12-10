import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Badge, ButtonLink, Card, EmptyState, Icon, ProgressBar, StatCard, StatusBadge } from '../../../components/ui'
import { RankedBars, TrendChart } from '../../../components/charts/Charts'
import { useWorkspace } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { useI18n } from '../../../i18n/I18nProvider'
import { codeLabel } from '../../../i18n/labels'
import {
  change,
  inventoryFor,
  itemSales,
  ordersFor,
  ordersInRange,
  performance,
  salesTrend,
} from '../../../data/selectors'
import { addDays, formatDate, formatMoney, formatNumber, formatRelative, formatShortDate, formatTime, fullName, toISODate, today } from '../../../utils/format'

const partOfDay = () => {
  const h = new Date().getHours()
  return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
}

export default function Overview() {
  const { db, version, user } = useData()
  const { t } = useI18n()
  const k = (key, vars) => t(`business.overview.${key}`, vars)
  const { rid, restaurant, can, allowed } = useWorkspace()
  // Sales figures come from the reports/analytics API and audit events from the audit API;
  // both are owner/manager only, so staff get an operational dashboard instead.
  const insights = allowed('viewReports')
  const auditVisible = allowed('viewAudit')

  const data = useMemo(() => {
    const end = today()
    const start = toISODate(addDays(new Date(), -29))
    const prevStart = toISODate(addDays(new Date(), -59))
    const prevEnd = toISODate(addDays(new Date(), -30))
    const current = ordersInRange(db, rid, start, end)
    const previous = ordersInRange(db, rid, prevStart, prevEnd)
    const perf = performance(db, current)
    const prevPerf = performance(db, previous)
    const todayOrders = ordersInRange(db, rid, end, end)
    const tables = db.tables.filter((t) => t.restaurant_id === rid)
    const seated = tables.filter((t) => t.status === 'occupied').length
    const usable = tables.filter((t) => t.status !== 'inactive').length
    const upcoming = db.reservations
      .filter((r) => r.restaurant_id === rid && r.reservation_date >= end && ['pending', 'confirmed'].includes(r.status))
      .sort((a, b) => `${a.reservation_date}${a.start_time}`.localeCompare(`${b.reservation_date}${b.start_time}`))
    const reservationsToday = upcoming.filter((r) => r.reservation_date === end)
    return {
      perf,
      prevPerf,
      todayRevenue: performance(db, todayOrders).gross_sales,
      todayOrders: todayOrders.length,
      trend: salesTrend(db, current, start, end).map((r) => ({ label: formatShortDate(r.period), gross_sales: r.gross_sales, paid_amount: r.paid_amount })),
      top: itemSales(current).slice(0, 5),
      recent: ordersFor(db, rid).slice(0, 6),
      upcoming: upcoming.slice(0, 5),
      reservationsToday,
      guestsToday: reservationsToday.reduce((s, r) => s + r.party_size, 0),
      seated,
      usable,
      lowStock: inventoryFor(db, rid).filter((i) => i.status === 'low' || i.status === 'out'),
      activity: db.audit.filter((e) => e.restaurant_id === rid).slice(0, 6),
    }
  }, [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps

  const occupancy = data.usable ? data.seated / data.usable : 0

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <p className="row text-sm text-muted" style={{ '--gap': '8px' }}>
            <span className="live-dot" aria-hidden /> {restaurant.name} · {formatDate(new Date(), { weekday: 'long', month: 'long', day: 'numeric' })}
          </p>
          <h1 className="greeting" style={{ marginTop: 6 }}>
            {t(`business.overview.greeting.${partOfDay()}`, { name: user.first_name || fullName(user) })}
          </h1>
        </div>
        <div className="page-header__actions">
          <ButtonLink to="/app/reservations" variant="secondary" icon="calendar">
            {t('business.nav.reservations')}
          </ButtonLink>
          <ButtonLink to="/app/orders?new=1" icon="plus">
            {k('newOrder')}
          </ButtonLink>
        </div>
      </div>

      <div className="grid grid--4">
        {insights ? (
          <>
            <StatCard label={k('revenue30')} icon="wallet" value={formatMoney(data.perf.gross_sales, { compact: data.perf.gross_sales > 99999 })} delta={change(data.perf.gross_sales, data.prevPerf.gross_sales)} />
            <StatCard label={k('orders30')} icon="receipt" value={formatNumber(data.perf.total_orders)} delta={change(data.perf.total_orders, data.prevPerf.total_orders)} />
          </>
        ) : (
          <StatCard label={k('ordersToday')} icon="receipt" value={formatNumber(data.todayOrders)} hint={k('ordersTodayHint')} />
        )}
        <StatCard label={k('reservationsToday')} icon="calendar" value={formatNumber(data.reservationsToday.length)} hint={k('guestsExpected', { count: data.guestsToday })} />
        <div className="card stat">
          <div className="stat__top">
            <span>{k('occupancy')}</span>
            <span className="stat__icon">
              <Icon name="table" />
            </span>
          </div>
          <div className="stat__value">{Math.round(occupancy * 100)}%</div>
          <ProgressBar value={occupancy * 100} label={k('occupancy')} tone={occupancy > 0.85 ? 'warning' : undefined} />
          <div className="stat__meta">
            {k('seatedNow', { seated: data.seated, count: data.usable })}
          </div>
        </div>
      </div>

      {insights && (
      <div className="dash-grid">
        <Card
          title={k('revenue')}
          subtitle={k('revenueSubtitle', { average: formatMoney(data.perf.average_order_value) })}
          action={
            can('manager') && (
              <ButtonLink to="/app/analytics" variant="tertiary" size="sm" trailingIcon="arrowRight">
                {t('business.nav.analytics')}
              </ButtonLink>
            )
          }
        >
          <TrendChart
            data={data.trend}
            series={[
              { key: 'gross_sales', label: k('grossSales'), color: 'var(--chart-1)' },
              { key: 'paid_amount', label: k('collected'), color: 'var(--chart-2)' },
            ]}
            formatValue={(v) => formatMoney(v)}
            formatAxis={(v) => formatMoney(v, { compact: true })}
          />
        </Card>
        <Card title={k('popular')} subtitle={k('popularSubtitle')}>
          {data.top.length ? (
            <RankedBars data={data.top.map((t) => ({ label: t.item_name, value: t.quantity_sold, hint: k('itemRevenue', { amount: formatMoney(t.gross_sales) }) }))} formatValue={(v) => k('sold', { count: v })} />
          ) : (
            <EmptyState icon="utensils" title={k('noSales')} />
          )}
        </Card>
      </div>
      )}

      <div className="dash-grid">
        <Card
          title={k('recentOrders')}
          subtitle={insights ? `${k('ordersTodayCount', { count: data.todayOrders })} · ${formatMoney(data.todayRevenue)}` : k('ordersTodayCount', { count: data.todayOrders })}
          action={
            <ButtonLink to="/app/orders" variant="tertiary" size="sm" trailingIcon="arrowRight">
              {k('allOrders')}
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
                    {t('business.orderNumber', { id: o.id })} {o.table_id && <span className="text-subtle">· {t('business.tableNumber', { number: db.tables.find((x) => x.id === o.table_id)?.table_number })}</span>}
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
          title={k('upcoming')}
          action={
            <ButtonLink to="/app/reservations" variant="tertiary" size="sm" trailingIcon="arrowRight">
              {k('viewAll')}
            </ButtonLink>
          }
        >
          {data.upcoming.length ? (
            data.upcoming.map((r) => (
              <div key={r.id} className="list-row">
                <span className="time-chip">
                  {formatTime(r.start_time)}
                  <span className="text-subtle" style={{ fontWeight: 500 }}>
                    {r.reservation_date === today() ? k('today') : formatShortDate(r.reservation_date)}
                  </span>
                </span>
                <div className="spacer">
                  <p className="list-row__title">{r.guest_name || fullName(db.users.find((u) => u.id === r.customer_id))}</p>
                  <p className="list-row__meta">
                    {t('business.guests', { count: r.party_size })} · {t('business.tableNumber', { number: r.table_number })}
                  </p>
                </div>
                <StatusBadge status={r.status} />
              </div>
            ))
          ) : (
            <EmptyState icon="calendar" title={k('noUpcoming')} />
          )}
        </Card>
      </div>

      <div className="dash-grid">
        {auditVisible && (
        <Card title={k('activity')} subtitle={k('activitySubtitle')}>
          {data.activity.map((e) => (
            <div key={e.id} className="list-row">
              <span className="stat__icon">
                <Icon name="activity" />
              </span>
              <div className="spacer">
                <p className="text-sm">
                  <span className="strong">{fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })}</span>{' '}
                  <span className="text-muted">{codeLabel('audit', e.action).toLowerCase()}</span>
                </p>
                <p className="list-row__meta">{formatRelative(e.created_at)}</p>
              </div>
            </div>
          ))}
        </Card>
        )}
        <Card
          title={k('inventoryAlerts')}
          action={
            data.lowStock.length > 0 && <Badge tone="warning">{t('business.items', { count: data.lowStock.length })}</Badge>
          }
        >
          {data.lowStock.length ? (
            data.lowStock.slice(0, 5).map((i) => (
              <Link key={i.id} to={`/app/inventory/${i.id}`} className="list-row">
                <div className="spacer">
                  <p className="list-row__title">{i.name}</p>
                  <p className="list-row__meta">
                    {k('left', { amount: formatNumber(i.balance, 2), unit: i.unit })}
                  </p>
                </div>
                <StatusBadge status={i.status} />
              </Link>
            ))
          ) : (
            <EmptyState icon="package" title={k('stockHealthy')} />
          )}
        </Card>
      </div>
    </div>
  )
}
