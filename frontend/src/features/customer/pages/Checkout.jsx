import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Alert, Button, Card, Field, Input, PageHeader, SegmentedControl, rules, schema, useForm, useToast } from '../../../components/ui'
import { useCart } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { useCurrency } from '../../../utils/format'
import { OrderSummary } from './Cart'
import { useT } from '../../../i18n/I18nProvider'

export default function Checkout() {
  const cart = useCart()
  const { db, user, actions } = useData()
  const { t, k } = useT('customer.checkout')
  const navigate = useNavigate()
  const toast = useToast()
  const [placing, setPlacing] = useState(false)
  const [when, setWhen] = useState('asap')
  const [error, setError] = useState('')
  const form = useForm(
    { name: `${user.first_name} ${user.last_name}`.trim(), phone: user.phone ?? '', time: '' },
    schema({
      name: rules.required(t('admin.messages.name')),
      phone: [rules.required(t('auth.fields.phone')), (v) => (!/^[+\d][\d\s()-]{6,}$/.test(v) ? t('validation.phoneInvalid') : '')],
      time: (v) => (when === 'later' && !v ? k('chooseTime') : ''),
    }),
  )
  const restaurant = db.restaurants.find((r) => r.id === cart.restaurantId)
  useCurrency(restaurant?.currency)
  if (!cart.count) return <Navigate to="/eat/cart" replace />

  const place = form.handleSubmit(async (values) => {
    setPlacing(true)
    setError('')
    {
      // These notes are read by the restaurant's staff, so they stay in English
      // whatever language the guest browses in.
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
        toast.success(k('placed'), k('placedBody', { name: restaurant.name }))
        navigate(`/eat/orders/${order.id}?placed=1`, { replace: true })
      }
    }
  })

  return (
    <>
      <PageHeader breadcrumbs={[{ label: t('customer.cart.title'), to: '/eat/cart' }, { label: k('title') }]} title={k('title')} description={k('pickupFrom', { name: restaurant?.name ?? '' })} />
      <form className="r-layout" style={{ marginTop: 0 }} onSubmit={place} noValidate>
        <div className="stack" style={{ '--gap': '20px' }}>
          <Card title={k('pickupTime')}>
            <div className="stack">
              <SegmentedControl
                label={k('pickupTime')}
                value={when}
                onChange={setWhen}
                options={[
                  { value: 'asap', label: k('asap') },
                  { value: 'later', label: k('schedule') },
                ]}
              />
              {when === 'later' && (
                <Field label={k('pickupAt')} required error={form.errors.time}>
                  <Input type="time" {...form.bind('time')} style={{ maxWidth: 180 }} />
                </Field>
              )}
            </div>
          </Card>
          <Card title={k('details')}>
            <div className="form-grid form-grid--2">
              <Field label={t('admin.messages.name')} required error={form.errors.name}>
                <Input autoComplete="name" {...form.bind('name')} />
              </Field>
              <Field label={t('auth.fields.phone')} required error={form.errors.phone} hint={k('phoneHint')}>
                <Input type="tel" autoComplete="tel" {...form.bind('phone')} />
              </Field>
            </div>
          </Card>
          <Card title={k('payment')}>
            <Alert tone="info" title={k('payAtRestaurant')}>
              {k('payBody')}
            </Alert>
          </Card>
          {error && <Alert tone="danger" title={k('failed')}>{error}</Alert>}
        </div>
        <aside className="r-layout__aside">
          <OrderSummary cart={cart}>
            <Button type="submit" block size="lg" loading={placing}>
              {placing ? k('placing') : k('place')}
            </Button>
            <p className="text-xs text-subtle" style={{ marginTop: 12 }}>{k('agree')}</p>
          </OrderSummary>
        </aside>
      </form>
    </>
  )
}
