import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Alert, Button, Card, Field, Input, PageHeader, SegmentedControl, rules, schema, useForm, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { useCurrency } from '../../../utils/format'
import { OrderSummary } from './Cart'

export default function Checkout() {
  const cart = useCart()
  const { db, user, actions } = useData()
  const navigate = useNavigate()
  const toast = useToast()
  const [placing, setPlacing] = useState(false)
  const [when, setWhen] = useState('asap')
  const [error, setError] = useState('')
  const form = useForm(
    { name: `${user.first_name} ${user.last_name}`.trim(), phone: user.phone ?? '', time: '' },
    schema({
      name: rules.required('Name'),
      phone: [rules.required('Phone'), (v) => (!/^[+\d][\d\s()-]{6,}$/.test(v) ? 'Enter a valid phone number.' : '')],
      time: (v) => (when === 'later' && !v ? 'Choose a pickup time.' : ''),
    }),
  )
  const restaurant = db.restaurants.find((r) => r.id === cart.restaurantId)
  useCurrency(restaurant?.currency)
  if (!cart.count) return <Navigate to="/eat/cart" replace />

  const place = form.handleSubmit(async (values) => {
    setPlacing(true)
    setError('')
    {
      const pickup = when === 'asap' ? 'ASAP' : values.time
      const order = await attempt(
        () =>
          actions.placeOrder(cart.restaurantId, {
            notes: [cart.notes, `Pickup: ${pickup}`, `Contact: ${values.name}, ${values.phone}`].filter(Boolean).join(' · '),
            items: cart.lines.map((l) => ({ menu_item_id: l.id, quantity: l.quantity })),
          }),
        { setErrors: (e) => setError(Object.values(e)[0]) },
      )
      setPlacing(false)
      if (order) {
        cart.clear()
        toast.success('Order placed', `${restaurant.name} has received your order.`)
        navigate(`/eat/orders/${order.id}?placed=1`, { replace: true })
      }
    }
  })

  return (
    <>
      <PageHeader breadcrumbs={[{ label: 'Your order', to: '/eat/cart' }, { label: 'Checkout' }]} title="Checkout" description={`Pickup from ${restaurant?.name}`} />
      <form className="r-layout" style={{ marginTop: 0 }} onSubmit={place} noValidate>
        <div className="stack" style={{ '--gap': '20px' }}>
          <Card title="Pickup time">
            <div className="stack">
              <SegmentedControl
                label="Pickup time"
                value={when}
                onChange={setWhen}
                options={[
                  { value: 'asap', label: 'As soon as possible (20–30 min)' },
                  { value: 'later', label: 'Schedule' },
                ]}
              />
              {when === 'later' && (
                <Field label="Pickup at" required error={form.errors.time}>
                  <Input type="time" {...form.bind('time')} style={{ maxWidth: 180 }} />
                </Field>
              )}
            </div>
          </Card>
          <Card title="Your details">
            <div className="form-grid form-grid--2">
              <Field label="Name" required error={form.errors.name}>
                <Input autoComplete="name" {...form.bind('name')} />
              </Field>
              <Field label="Phone" required error={form.errors.phone} hint="The restaurant calls this number if needed.">
                <Input type="tel" autoComplete="tel" {...form.bind('phone')} />
              </Field>
            </div>
          </Card>
          <Card title="Payment">
            <Alert tone="info" title="Pay at the restaurant">
              You pay when you collect, by card, cash or mobile money. The restaurant records your payment and you can see it under Profile › Payment records.
            </Alert>
          </Card>
          {error && <Alert tone="danger" title="We could not place your order">{error}</Alert>}
        </div>
        <aside className="r-layout__aside">
          <OrderSummary cart={cart}>
            <Button type="submit" block size="lg" loading={placing}>
              {placing ? 'Placing order…' : 'Place order'}
            </Button>
            <p className="text-xs text-subtle" style={{ marginTop: 12 }}>By placing this order you agree to the restaurant’s cancellation policy.</p>
          </OrderSummary>
        </aside>
      </form>
    </>
  )
}
