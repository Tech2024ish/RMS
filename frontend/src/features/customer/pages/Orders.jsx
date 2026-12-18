import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DetailList, EmptyState, Field, Icon, Input, PageHeader, SegmentedControl, StatusBadge, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { menuItems, paymentSummary } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDate, formatDateTime, formatMoney, formatRelative, formatTime, useCurrency } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'
import { ListSkeleton, LoadFailed } from '../components/GuestUI'
import { reorderable } from '../lib/cart'
import { useT } from '../../../i18n/I18nProvider'

// Order progress steps; titles and bodies are customer.orders.steps.<status>.{title,body}
// (customer.orders.tableSteps.<status> for orders served at the guest's booked table).
const STEPS = ['pending', 'confirmed', 'preparing', 'ready', 'completed']
const isActive = (o) => !['completed', 'cancelled'].includes(o.status)

/**
 * "Order again": reads the restaurant's current menu, puts what is still available in the
 * cart at today's prices and opens it. Asks first when that would replace another cart.
 */
function useReorder() {
  const { db, actions } = useData()
  const cart = useCart()
  const navigate = useNavigate()
  const toast = useToast()
  const { k } = useT('customer.orders')
  const [confirming, setConfirming] = useState(null)
  const [busyId, setBusyId] = useState(null)

  const run = async (order) => {
    setConfirming(null)
    setBusyId(order.id)
    try {
      await actions.loadMenu(order.restaurant_id)
    } catch {
      setBusyId(null)
      return toast.error(k('reorderFailed'))
    }
    setBusyId(null)
    const { lines, missing } = reorderable(order.items, menuItems(db, order.restaurant_id))
    if (!lines.length) return toast.error(k('nothingAvailable'), k('nothingAvailableBody'))
    cart.clear()
    lines.forEach((l) => cart.add(order.restaurant_id, l.item, l.quantity))
    if (missing) toast.info(k('someUnavailable'), k('someUnavailableBody'))
    navigate('/eat/cart')
  }

  const start = (order) => (cart.count > 0 ? setConfirming(order) : run(order))
  const canReorder = (order) => db.restaurants.find((r) => r.id === order.restaurant_id)?.accepts_online_orders !== false

  const dialog = (
    <ConfirmDialog
      open={Boolean(confirming)}
      tone="warning"
      onClose={() => setConfirming(null)}
      onConfirm={() => run(confirming)}
      title={k('replaceTitle')}
      body={k('replaceBody')}
      confirmLabel={k('replaceConfirm')}
    />
  )
  return { start, busyId, canReorder, dialog }
}

export function Orders() {
  const { db, version, user, actions } = useData()
  const { t, k } = useT('customer.orders')
  const [filter, setFilter] = useState('all')
  const reorder = useReorder()
  const orders = useMemo(() => db.orders.filter((o) => o.customer_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at)), [db, version, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const visible = orders.filter((o) => filter === 'all' || (filter === 'active' ? isActive(o) : !isActive(o)))

  let body
  if (!db.mineLoaded) body = db.mineError ? <LoadFailed onRetry={() => actions.loadMine().catch(() => {})} /> : <ListSkeleton rows={3} />
  else if (!visible.length) body = <EmptyState icon="bag" title={k('none')} body={k('noneBody')} action={<ButtonLink to="/eat/discover">{k('findFood')}</ButtonLink>} />
  else {
    body = (
      <ul className="stack" aria-label={t('customer.nav.orders')}>
        {visible.map((o) => {
          const r = db.restaurants.find((x) => x.id === o.restaurant_id)
          const active = isActive(o)
          return (
            <li key={o.id} className="c-list-card" style={{ alignItems: 'flex-start' }}>
              <span className="thumb">
                <Media src={r?.listing?.image} />
              </span>
              <div className="spacer" style={{ minWidth: 0 }}>
                <div className="row row--between" style={{ alignItems: 'flex-start' }}>
                  <Link to={`/eat/orders/${o.id}`} className="strong">
                    {r?.name ?? o.restaurant_name}
                  </Link>
                  <StatusBadge status={o.status} />
                </div>
                <p className="text-sm text-muted truncate">{o.items.map((i) => `${i.quantity}× ${i.item_name}`).join(', ')}</p>
                <div className="row row--wrap row--between" style={{ marginTop: 8 }}>
                  <span className="text-xs text-subtle">
                    #{o.id} · <time dateTime={o.created_at}>{formatRelative(o.created_at)}</time> · <span className="price">{formatMoney(o.total, { currency: r?.currency })}</span>
                  </span>
                  <div className="row" style={{ '--gap': '6px' }}>
                    {!active && reorder.canReorder(o) && (
                      <Button size="sm" variant="secondary" icon="refresh" loading={reorder.busyId === o.id} onClick={() => reorder.start(o)}>
                        {k('reorder')}
                      </Button>
                    )}
                    <ButtonLink to={`/eat/orders/${o.id}`} size="sm" variant={active ? 'primary' : 'ghost'}>
                      {active ? k('track') : k('details')}
                    </ButtonLink>
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <>
      <PageHeader title={t('customer.nav.orders')} description={k('description')} />
      <SegmentedControl
        label={k('filter')}
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: t('ui.all'), count: orders.length },
          { value: 'active', label: k('inProgress'), count: orders.filter(isActive).length },
          { value: 'past', label: k('past') },
        ]}
      />
      <div style={{ marginTop: 20 }}>{body}</div>
      {reorder.dialog}
    </>
  )
}

const MOMO_POLL_MS = 3000

/** "Pay with MTN MoMo": send the prompt, then follow it until the guest approves or declines. */
function MomoPayment({ order, outstanding }) {
  const { user, actions, platform } = useData()
  const { k } = useT('customer.orders')
  const toast = useToast()
  const [requests, setRequests] = useState([])
  const [phone, setPhone] = useState(user.phone ?? '')
  const [sending, setSending] = useState(false)
  const latest = requests[0]
  const pending = latest?.status === 'pending'
  const enabled = platform.momoEnabled

  useEffect(() => {
    if (!enabled) return undefined
    let stopped = false
    let timer
    const check = async () => {
      try {
        const list = await actions.loadMomoPayments(order.id)
        if (stopped) return
        setRequests((before) => {
          if (before[0]?.status === 'pending' && list[0]?.status === 'successful') toast.success(k('momo.paidTitle'))
          return list
        })
        if (list[0]?.status === 'pending') timer = setTimeout(check, MOMO_POLL_MS)
      } catch {
        // Offline or signed out: the page still works without MoMo status.
      }
    }
    check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [enabled, order.id, actions, toast, k, pending])

  if (!enabled || order.status === 'cancelled' || (!latest && outstanding <= 0)) return null

  const send = async () => {
    setSending(true)
    const request = await attempt(() => actions.startMomoPayment(order.id, phone), { toast })
    setSending(false)
    if (request) setRequests((list) => [request, ...list])
  }

  return (
    <Card title={k('momo.title')}>
      {pending ? (
        <Alert tone="info" title={k('momo.pendingTitle')}>
          {k('momo.pendingBody', { amount: formatMoney(latest.amount), phone: latest.phone })}
        </Alert>
      ) : latest?.status === 'successful' ? (
        <Alert tone={latest.payment_id ? 'success' : 'warning'} title={k('momo.paidTitle')}>
          {latest.payment_id ? k('momo.paidBody', { amount: formatMoney(latest.amount) }) : latest.reason}
        </Alert>
      ) : (
        <div className="stack">
          {latest?.status === 'failed' && (
            <Alert tone="danger" title={k('momo.failedTitle')}>
              {latest.reason || k('momo.failedBody')}
            </Alert>
          )}
          {outstanding > 0 && (
            <>
              <Field label={k('momo.phone')} hint={k('momo.phoneHint')}>
                <Input type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </Field>
              <Button block loading={sending} disabled={!phone.trim()} onClick={send}>
                {k('momo.pay', { amount: formatMoney(outstanding) })}
              </Button>
            </>
          )}
        </div>
      )}
    </Card>
  )
}

export function OrderTracking() {
  const { orderId } = useParams()
  const [params] = useSearchParams()
  const { db, user, actions } = useData()
  const { t, k } = useT('customer.orders')
  const toast = useToast()
  const [cancelling, setCancelling] = useState(false)
  const [busy, setBusy] = useState(false)
  const reorder = useReorder()
  const order = db.orders.find((o) => o.id === Number(orderId) && o.customer_id === user.id)
  useCurrency(db.restaurants.find((r) => r.id === order?.restaurant_id)?.currency)
  if (!order) {
    if (!db.mineLoaded) return db.mineError ? <LoadFailed onRetry={() => actions.loadMine().catch(() => {})} /> : <ListSkeleton rows={2} />
    return <EmptyState icon="bag" title={k('notFound')} action={<ButtonLink to="/eat/orders" variant="secondary">{t('customer.nav.orders')}</ButtonLink>} />
  }
  const restaurant = db.restaurants.find((r) => r.id === order.restaurant_id)
  const booking = order.reservation_id ? db.reservations.find((r) => r.id === order.reservation_id) : null
  const atTable = Boolean(order.reservation_id)
  const payment = paymentSummary(db, order)
  const status = order.status === 'served' ? 'ready' : order.status
  const index = STEPS.indexOf(status)
  const stepText = (key, part) => (atTable && ['ready', 'completed'].includes(key) ? k(`tableSteps.${key}.${part}`) : k(`steps.${key}.${part}`))

  return (
    <>
      {params.get('placed') && (
        <div className="confirm-hero">
          <span className="confirm-hero__icon">
            <Icon name="check" size={34} />
          </span>
          <h1 className="c-greeting">{t('customer.checkout.placed')}</h1>
          <p className="text-muted">{k('placedBody', { id: order.id, name: restaurant?.name ?? order.restaurant_name ?? '' })}</p>
        </div>
      )}
      {!params.get('placed') && (
        <PageHeader
          breadcrumbs={[{ label: t('customer.nav.orders'), to: '/eat/orders' }, { label: `#${order.id}` }]}
          title={t('business.orderNumber', { id: order.id })}
          description={`${restaurant?.name ?? order.restaurant_name ?? ''} · ${formatDateTime(order.created_at)}`}
        />
      )}
      <div className="r-layout" style={{ marginTop: 0 }}>
        <Card title={k('progress')}>
          {order.status === 'cancelled' ? (
            <Alert tone="danger" title={k('cancelledTitle')}>
              {restaurant?.phone ? k('cancelledBody', { name: restaurant.name, phone: restaurant.phone }) : k('cancelledBodyNoPhone')}
            </Alert>
          ) : (
            <ol className="tracker" aria-label={k('progress')}>
              {STEPS.map((key, i) => (
                <li key={key} className={cx(i < index && 'is-done', i === index && 'is-current', i === index && key === 'completed' && 'is-done')} aria-current={i === index ? 'step' : undefined}>
                  <span className="tracker__dot">{(i < index || (i === index && key === 'completed')) && <Icon name="check" size={12} />}</span>
                  <div>
                    <p className={cx('strong', i > index && 'text-subtle')}>{stepText(key, 'title')}</p>
                    <p className="text-sm text-muted">{stepText(key, 'body')}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {isActive(order) && <p className="text-xs text-subtle" style={{ marginTop: 16 }}>{k('liveHint')}</p>}
        </Card>
        <aside className="r-layout__aside stack">
          <Card title={k('items')}>
            <ul className="line-items">
              {order.items.map((i) => (
                <li key={i.id} className="row row--between text-sm" style={{ padding: '8px 0', borderBottom: '1px solid var(--color-line)' }}>
                  <span>
                    {i.quantity}× {i.item_name}
                  </span>
                  <span className="tabular">{formatMoney(i.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="row row--between" style={{ marginTop: 12 }}>
              <span className="strong">{t('customer.cart.total')}</span>
              <span className="price">{formatMoney(order.total)}</span>
            </div>
          </Card>
          <MomoPayment order={order} outstanding={payment.outstanding_total} />
          <Card title={atTable ? k('atTable') : k('pickup')}>
            <DetailList
              items={[
                [t('admin.restaurants.col.restaurant'), restaurant ? <Link key="r" to={`/eat/r/${restaurant.id}`}>{restaurant.name}</Link> : order.restaurant_name],
                restaurant?.address && [k('address'), restaurant.address],
                restaurant?.phone && [t('auth.fields.phone'), <a key="p" href={`tel:${restaurant.phone}`}>{restaurant.phone}</a>],
                atTable && [
                  k('booking'),
                  booking ? (
                    <Link key="b" to={`/eat/reservations/${booking.id}`}>
                      {formatDate(booking.reservation_date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(booking.start_time)}
                    </Link>
                  ) : (
                    `RES-${order.reservation_id}`
                  ),
                ],
                [t('customer.checkout.payment'), <StatusBadge key="p" status={payment.payment_status} />],
                order.notes && [k('notes'), order.notes],
              ].filter(Boolean)}
            />
          </Card>
          {!isActive(order) && reorder.canReorder(order) && (
            <Button variant="secondary" icon="refresh" block loading={reorder.busyId === order.id} onClick={() => reorder.start(order)}>
              {k('again')}
            </Button>
          )}
          {order.status === 'pending' && (
            <Button variant="ghost" block onClick={() => setCancelling(true)} style={{ color: 'var(--color-danger)' }}>
              {k('cancel')}
            </Button>
          )}
        </aside>
      </div>
      <ConfirmDialog
        open={cancelling}
        loading={busy}
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          setBusy(true)
          await attempt(() => actions.cancelMyOrder(order.id), { toast, success: k('cancelled') })
          setBusy(false)
          setCancelling(false)
        }}
        title={k('cancelTitle', { id: order.id })}
        body={k('cancelBody', { name: restaurant?.name ?? order.restaurant_name ?? '' })}
        confirmLabel={k('cancel')}
      />
      {reorder.dialog}
    </>
  )
}
