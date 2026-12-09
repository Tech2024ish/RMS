import { Link, useNavigate } from 'react-router-dom'
import { Button, ButtonLink, Card, ConfirmDialog, EmptyState, Field, Icon, PageHeader, Textarea } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { formatMoney, useCurrency } from '../../../utils/format'
import { useState } from 'react'

export function QtyControl({ value, onChange, label }) {
  return (
    <div className="qty">
      <button type="button" onClick={() => onChange(value - 1)} aria-label={value === 1 ? `Remove ${label}` : `Decrease ${label}`}>
        <Icon name={value === 1 ? 'trash' : 'minus'} size={14} />
      </button>
      <span aria-live="polite">{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} aria-label={`Increase ${label}`}>
        <Icon name="plus" size={14} />
      </button>
    </div>
  )
}

export function OrderSummary({ cart, children }) {
  return (
    <Card title="Order summary">
      <div className="totals" style={{ paddingTop: 0 }}>
        <div>
          <span className="text-muted">Items ({cart.count})</span>
          <span className="tabular">{formatMoney(cart.subtotal)}</span>
        </div>
        <div>
          <span className="text-muted">Service</span>
          <span className="tabular">Included</span>
        </div>
        <hr className="divider" />
        <div className="totals__grand">
          <span>Total</span>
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
  const navigate = useNavigate()
  const [clearing, setClearing] = useState(false)
  const restaurant = db.restaurants.find((r) => r.id === cart.restaurantId)
  useCurrency(restaurant?.currency)

  if (!cart.count) {
    return (
      <EmptyState
        icon="bag"
        title="Your order is empty"
        body="Browse a menu and add dishes to start an order."
        action={<ButtonLink to="/eat/discover">Discover restaurants</ButtonLink>}
      />
    )
  }

  return (
    <>
      <PageHeader title="Your order" description={<>From <Link to={`/eat/r/${restaurant?.id}`} className="strong">{restaurant?.name}</Link> · pickup</>} />
      <div className="r-layout" style={{ marginTop: 0 }}>
        <div className="stack">
          <Card flush>
            <ul>
              {cart.lines.map((l) => (
                <li key={l.id} className="list-row" style={{ padding: '16px 20px' }}>
                  <div className="spacer" style={{ minWidth: 0 }}>
                    <p className="strong truncate">{l.name}</p>
                    <p className="text-sm text-muted">{formatMoney(l.price)} each</p>
                  </div>
                  <QtyControl value={l.quantity} onChange={(q) => cart.setQuantity(l.id, q)} label={l.name} />
                  <span className="price" style={{ width: 80, textAlign: 'right' }}>{formatMoney(l.price * l.quantity)}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Field label="Notes for the kitchen" hint="Allergies or preferences.">
            <Textarea rows={3} value={cart.notes} onChange={(e) => cart.setNotes(e.target.value)} />
          </Field>
          <div className="row">
            <ButtonLink to={`/eat/r/${restaurant?.id}`} variant="ghost" icon="plus">
              Add more dishes
            </ButtonLink>
            <span className="spacer" />
            <Button variant="ghost" onClick={() => setClearing(true)} style={{ color: 'var(--color-danger)' }}>
              Clear order
            </Button>
          </div>
        </div>
        <aside className="r-layout__aside">
          <OrderSummary cart={cart}>
            <Button block size="lg" trailingIcon="arrowRight" onClick={() => navigate('/eat/checkout')}>
              Go to checkout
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
        title="Clear your order?"
        body="All dishes will be removed."
        confirmLabel="Clear order"
      />
    </>
  )
}
