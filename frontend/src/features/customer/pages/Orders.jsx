import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DetailList, EmptyState, Icon, PageHeader, SegmentedControl, StatusBadge, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { paymentSummary } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, formatRelative, useCurrency } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'

const STEPS = [
  ['pending', 'Order sent', 'Waiting for the restaurant to accept'],
  ['confirmed', 'Accepted', 'The restaurant has your order'],
  ['preparing', 'Being prepared', 'The kitchen is cooking'],
  ['ready', 'Ready for pickup', 'Head to the restaurant'],
  ['completed', 'Collected', 'Enjoy your meal'],
]

function useReorder() {
  const { db } = useData()
  const cart = useCart()
  const navigate = useNavigate()
  const toast = useToast()
  return (order) => {
    cart.clear()
    let added = 0
    order.items.forEach((i) => {
      const item = db.items.find((x) => x.id === i.menu_item_id && x.is_available)
      if (item) {
        cart.add(order.restaurant_id, item, i.quantity)
        added++
      }
    })
    if (added < order.items.length) toast.info('Some dishes are unavailable', 'We added everything we could.')
    navigate('/eat/cart')
  }
}

export function Orders() {
  const { db, version, user } = useData()
  const [filter, setFilter] = useState('all')
  const reorder = useReorder()
  const orders = useMemo(() => db.orders.filter((o) => o.customer_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at)), [db, version, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const active = (o) => !['completed', 'cancelled'].includes(o.status)
  const visible = orders.filter((o) => filter === 'all' || (filter === 'active' ? active(o) : !active(o)))

  return (
    <>
      <PageHeader title="My orders" description="Track current orders and reorder favourites." />
      <SegmentedControl
        label="Filter orders"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'All', count: orders.length },
          { value: 'active', label: 'In progress', count: orders.filter(active).length },
          { value: 'past', label: 'Past' },
        ]}
      />
      <div className="stack" style={{ marginTop: 20 }}>
        {visible.length === 0 && <EmptyState icon="bag" title="No orders here" body="Orders you place appear here." action={<ButtonLink to="/eat/discover">Find something to eat</ButtonLink>} />}
        {visible.map((o) => {
          const r = db.restaurants.find((x) => x.id === o.restaurant_id)
          return (
            <div key={o.id} className="c-list-card" style={{ alignItems: 'flex-start' }}>
              <span className="thumb">
                <Media src={r?.listing?.image} />
              </span>
              <div className="spacer" style={{ minWidth: 0 }}>
                <div className="row row--between">
                  <Link to={`/eat/orders/${o.id}`} className="strong">{r?.name}</Link>
                  <StatusBadge status={o.status} />
                </div>
                <p className="text-sm text-muted truncate">{o.items.map((i) => `${i.quantity}× ${i.item_name}`).join(', ')}</p>
                <div className="row row--between" style={{ marginTop: 8 }}>
                  <span className="text-xs text-subtle">
                    #{o.id} · {formatRelative(o.created_at)} · <span className="price">{formatMoney(o.total, { currency: r?.currency })}</span>
                  </span>
                  <div className="row" style={{ '--gap': '6px' }}>
                    {!active(o) && (
                      <Button size="sm" variant="secondary" icon="refresh" onClick={() => reorder(o)}>
                        Reorder
                      </Button>
                    )}
                    <ButtonLink to={`/eat/orders/${o.id}`} size="sm" variant={active(o) ? 'primary' : 'ghost'}>
                      {active(o) ? 'Track' : 'Details'}
                    </ButtonLink>
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </>
  )
}

export function OrderTracking() {
  const { orderId } = useParams()
  const [params] = useSearchParams()
  const { db, user, actions } = useData()
  const toast = useToast()
  const [cancelling, setCancelling] = useState(false)
  const reorder = useReorder()
  const order = db.orders.find((o) => o.id === Number(orderId) && o.customer_id === user.id)
  useCurrency(db.restaurants.find((r) => r.id === order?.restaurant_id)?.currency)
  if (!order) return <EmptyState icon="bag" title="Order not found" action={<ButtonLink to="/eat/orders" variant="secondary">My orders</ButtonLink>} />
  const restaurant = db.restaurants.find((r) => r.id === order.restaurant_id)
  const payment = paymentSummary(db, order)
  const status = order.status === 'served' ? 'ready' : order.status
  const index = STEPS.findIndex(([s]) => s === status)

  return (
    <>
      {params.get('placed') && (
        <div className="confirm-hero">
          <span className="confirm-hero__icon">
            <Icon name="check" size={34} />
          </span>
          <h1 className="c-greeting">Order placed</h1>
          <p className="text-muted">Order #{order.id} has gone to {restaurant?.name}. We will update this page as it progresses.</p>
        </div>
      )}
      {!params.get('placed') && <PageHeader breadcrumbs={[{ label: 'My orders', to: '/eat/orders' }, { label: `#${order.id}` }]} title={`Order #${order.id}`} description={`${restaurant?.name} · ${formatDateTime(order.created_at)}`} />}
      <div className="r-layout" style={{ marginTop: 0 }}>
        <Card title="Status">
          {order.status === 'cancelled' ? (
            <Alert tone="danger" title="This order was cancelled">If you were charged, contact {restaurant?.name} on {restaurant?.phone}.</Alert>
          ) : (
            <ol className="tracker">
              {STEPS.map(([key, title, body], i) => (
                <li key={key} className={cx(i < index && 'is-done', i === index && 'is-current', i === index && key === 'completed' && 'is-done')}>
                  <span className="tracker__dot">{(i < index || (i === index && key === 'completed')) && <Icon name="check" size={12} />}</span>
                  <div>
                    <p className={cx('strong', i > index && 'text-subtle')}>{title}</p>
                    <p className="text-sm text-muted">{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <aside className="r-layout__aside stack">
          <Card title="Items">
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
              <span className="strong">Total</span>
              <span className="price">{formatMoney(order.total)}</span>
            </div>
          </Card>
          <Card title="Pickup">
            <DetailList
              items={[
                ['Restaurant', restaurant?.name],
                ['Address', restaurant?.address],
                ['Phone', restaurant?.phone],
                ['Payment', <StatusBadge key="p" status={payment.payment_status} />],
              ]}
            />
          </Card>
          {['completed', 'cancelled'].includes(order.status) && (
            <Button variant="secondary" icon="refresh" block onClick={() => reorder(order)}>
              Order again
            </Button>
          )}
          {order.status === 'pending' && (
            <Button variant="ghost" block onClick={() => setCancelling(true)} style={{ color: 'var(--color-danger)' }}>
              Cancel order
            </Button>
          )}
        </aside>
      </div>
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          await attempt(() => actions.cancelMyOrder(order.id), { toast, success: 'Order cancelled' })
          setCancelling(false)
        }}
        title={`Cancel order #${order.id}?`}
        body={`${restaurant?.name ?? 'The restaurant'} has not accepted it yet, so you can still withdraw it.`}
        confirmLabel="Cancel order"
      />
    </>
  )
}
