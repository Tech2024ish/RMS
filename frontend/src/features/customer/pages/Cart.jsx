import { Link, useNavigate } from 'react-router-dom'
import { Button, ButtonLink, Card, ConfirmDialog, EmptyState, Field, Icon, PageHeader, Textarea } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { formatMoney, useCurrency } from '../../../utils/format'
import { useState } from 'react'
import { useT } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'
import { translate } from '../../../i18n/runtime'

export function QtyControl({ value, onChange, label }) {
  return (
    <div className="qty">
      <button type="button" onClick={() => onChange(value - 1)} aria-label={translate(value === 1 ? 'customer.cart.removeLine' : 'customer.cart.decreaseLine', { name: label })}>
        <Icon name={value === 1 ? 'trash' : 'minus'} size={14} />
      </button>
      <span aria-live="polite">{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} aria-label={translate('customer.cart.increaseLine', { name: label })}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  )
}

export function OrderSummary({ cart, children }) {
  const { k } = useT('customer.cart')
  return (
    <Card title={k('summary')}>
      <div className="totals" style={{ paddingTop: 0 }}>
        <div>
          <span className="text-muted">{k('itemsCount', { count: cart.count })}</span>
          <span className="tabular">{formatMoney(cart.subtotal)}</span>
        </div>
        <div>
          <span className="text-muted">{k('service')}</span>
          <span className="tabular">{k('included')}</span>
        </div>
        <hr className="divider" />
        <div className="totals__grand">
          <span>{k('total')}</span>
          <span className="tabular">{formatMoney(cart.subtotal)}</span>
        </div>
      </div>
      {children && <div style={{ marginTop: 20 }}>{children}</div>}
    </Card>
  )
}

export default function Cart() {
  const cart = useCart()
  const { db } = useData()
  const { t, k } = useT('customer.cart')
  const navigate = useNavigate()
  const [clearing, setClearing] = useState(false)
  const restaurant = db.restaurants.find((r) => r.id === cart.restaurantId)
  useCurrency(restaurant?.currency)

  if (!cart.count) {
    return (
      <EmptyState
        icon="bag"
        title={k('empty')}
        body={k('emptyBody')}
        action={<ButtonLink to="/eat/discover">{t('customer.discover.title')}</ButtonLink>}
      />
    )
  }

  return (
    <>
      <PageHeader title={k('title')} description={rich(k('from', { name: restaurant?.name ?? '' }), { link: (s) => <Link key="r" to={`/eat/r/${restaurant?.id}`} className="strong">{s}</Link> })} />
      <div className="r-layout" style={{ marginTop: 0 }}>
        <div className="stack">
          <Card flush>
            <ul>
              {cart.lines.map((l) => (
                <li key={l.id} className="list-row" style={{ padding: '16px 20px' }}>
                  <div className="spacer" style={{ minWidth: 0 }}>
                    <p className="strong truncate">{l.name}</p>
                    <p className="text-sm text-muted">{k('each', { price: formatMoney(l.price) })}</p>
                  </div>
                  <QtyControl value={l.quantity} onChange={(q) => cart.setQuantity(l.id, q)} label={l.name} />
                  <span className="price" style={{ minWidth: 80, flexShrink: 0, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatMoney(l.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Field label={k('notes')} hint={k('notesHint')}>
            <Textarea rows={3} value={cart.notes} onChange={(e) => cart.setNotes(e.target.value)} />
          </Field>
          <div className="row">
            <ButtonLink to={`/eat/r/${restaurant?.id}`} variant="ghost" icon="plus">
              {k('addMore')}
            </ButtonLink>
            <span className="spacer" />
            <Button variant="ghost" onClick={() => setClearing(true)} style={{ color: 'var(--color-danger)' }}>
              {k('clear')}
            </Button>
          </div>
        </div>
        <aside className="r-layout__aside">
          <OrderSummary cart={cart}>
            <Button block size="lg" trailingIcon="arrowRight" onClick={() => navigate('/eat/checkout')}>
              {k('checkout')}
            </Button>
          </OrderSummary>
        </aside>
      </div>
      <ConfirmDialog
        open={clearing}
        onClose={() => setClearing(false)}
        onConfirm={() => {
          cart.clear()
          setClearing(false)
        }}
        title={k('clearTitle')}
        body={k('clearBody')}
        confirmLabel={k('clear')}
      />
    </>
  )
}
