import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DetailList, EmptyState, Icon, PageHeader, SegmentedControl, StatusBadge, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { paymentSummary } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, formatRelative, useCurrency } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'
import { useT } from '../../../i18n/I18nProvider'

// Order progress steps; titles and bodies are customer.orders.steps.<status>.{title,body}.
const STEPS = ['pending', 'confirmed', 'preparing', 'ready', 'completed']

function useReorder() {
  const { db } = useData()
  const cart = useCart()
  const navigate = useNavigate()
  const toast = useToast()
  const { k } = useT('customer.orders')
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
    if (added < order.items.length) toast.info(k('someUnavailable'), k('someUnavailableBody'))
    navigate('/eat/cart')
  }
}

export function Orders() {
  const { db, version, user } = useData()
  const { t, k } = useT('customer.orders')
  const [filter, setFilter] = useState('all')
  const reorder = useReorder()
  const orders = useMemo(() => db.orders.filter((o) => o.customer_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at)), [db, version, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const active = (o) => !['completed', 'cancelled'].includes(o.status)
  const visible = orders.filter((o) => filter === 'all' || (filter === 'active' ? active(o) : !active(o)))

  return (
    <>
      <PageHeader title={t('customer.nav.orders')} description={k('description')} />
      <SegmentedControl
        label={k('filter')}
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: t('ui.all'), count: orders.length },
          { value: 'active', label: k('inProgress'), count: orders.filter(active).length },
          { value: 'past', label: k('past') },
        ]}
      />
      <div className="stack" style={{ marginTop: 20 }}>
        {visible.length === 0 && <EmptyState icon="bag" title={k('none')} body={k('noneBody')} action={<ButtonLink to="/eat/discover">{k('findFood')}</ButtonLink>} />}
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
                        {k('reorder')}
                      </Button>
                    )}
                    <ButtonLink to={`/eat/orders/${o.id}`} size="sm" variant={active(o) ? 'primary' : 'ghost'}>
                      {active(o) ? k('track') : k('details')}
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
  const { t, k } = useT('customer.orders')
  const toast = useToast()
  const [cancelling, setCancelling] = useState(false)
  const reorder = useReorder()
  const order = db.orders.find((o) => o.id === Number(orderId) && o.customer_id === user.id)
  useCurrency(db.restaurants.find((r) => r.id === order?.restaurant_id)?.currency)
  if (!order) return <EmptyState icon="bag" title={k('notFound')} action={<ButtonLink to="/eat/orders" variant="secondary">{t('customer.nav.orders')}</ButtonLink>} />
  const restaurant = db.restaurants.find((r) => r.id === order.restaurant_id)
  const payment = paymentSummary(db, order)
  const status = order.status === 'served' ? 'ready' : order.status
  const index = STEPS.indexOf(status)

  return (
    <>
      {params.get('placed') && (
        <div className="confirm-hero">
          <span className="confirm-hero__icon">
            <Icon name="check" size={34} />
          </span>
          <h1 className="c-greeting">{t('customer.checkout.placed')}</h1>
          <p className="text-muted">{k('placedBody', { id: order.id, name: restaurant?.name ?? '' })}</p>
        </div>
      )}
      {!params.get('placed') && <PageHeader breadcrumbs={[{ label: t('customer.nav.orders'), to: '/eat/orders' }, { label: `#${order.id}` }]} title={t('business.orderNumber', { id: order.id })} description={`${restaurant?.name} · ${formatDateTime(order.created_at)}`} />}
      <div className="r-layout" style={{ marginTop: 0 }}>
        <Card title={t('business.team.col.status')}>
          {order.status === 'cancelled' ? (
            <Alert tone="danger" title={k('cancelledTitle')}>{k('cancelledBody', { name: restaurant?.name ?? '', phone: restaurant?.phone ?? '' })}</Alert>
          ) : (
            <ol className="tracker">
              {STEPS.map((key, i) => (
                <li key={key} className={cx(i < index && 'is-done', i === index && 'is-current', i === index && key === 'completed' && 'is-done')}>
                  <span className="tracker__dot">{(i < index || (i === index && key === 'completed')) && <Icon name="check" size={12} />}</span>
                  <div>
                    <p className={cx('strong', i > index && 'text-subtle')}>{k(`steps.${key}.title`)}</p>
                    <p className="text-sm text-muted">{k(`steps.${key}.body`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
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
          <Card title={k('pickup')}>
            <DetailList
              items={[
                [t('admin.restaurants.col.restaurant'), restaurant?.name],
                [k('address'), restaurant?.address],
                [t('auth.fields.phone'), restaurant?.phone],
                [t('customer.checkout.payment'), <StatusBadge key="p" status={payment.payment_status} />],
              ]}
            />
          </Card>
          {['completed', 'cancelled'].includes(order.status) && (
            <Button variant="secondary" icon="refresh" block onClick={() => reorder(order)}>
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
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          await attempt(() => actions.cancelMyOrder(order.id), { toast, success: k('cancelled') })
          setCancelling(false)
        }}
        title={k('cancelTitle', { id: order.id })}
        body={k('cancelBody', { name: restaurant?.name ?? '' })}
        confirmLabel={k('cancel')}
      />
    </>
  )
}
