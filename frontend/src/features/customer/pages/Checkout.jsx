import { useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, DetailList, Field, Input, PageHeader, SegmentedControl, rules, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatDate, formatMoney, formatTime, today, useCurrency } from '../../../utils/format'
import { useNow } from '../../../utils/useNow'
import { useT } from '../../../i18n/I18nProvider'
import { CartProblems, OrderSummary } from './Cart'
import { Stepper } from '../components/GuestUI'
import { CONTACT_NAME_LIMIT, orderNotes, PHONE_PATTERN, pickupTimeError, upcomingBookings } from '../lib/cart'
import { useCheckedCart } from '../useCheckedCart'

const STEPS = ['how', 'details', 'review']

export default function Checkout() {
  const checked = useCheckedCart()
  const { cart, restaurant, check } = checked
  const { db, version, user, actions, platform } = useData()
  const { t, k } = useT('customer.checkout')
  const navigate = useNavigate()
  const toast = useToast()
  const now = useNow(30_000)
  const [step, setStep] = useState(0)
  const [type, setType] = useState('pickup')
  const [when, setWhen] = useState('asap')
  const [time, setTime] = useState('')
  const [timeTouched, setTimeTouched] = useState(false)
  const [reservationId, setReservationId] = useState(null)
  const [payWith, setPayWith] = useState('restaurant')
  const momo = platform.momoEnabled && payWith === 'momo'
  const [error, setError] = useState('')
  const [placing, setPlacing] = useState(false)
  const busy = useRef(false)
  useCurrency(restaurant?.currency)

  const form = useForm(
    { name: `${user.first_name} ${user.last_name}`.trim(), phone: user.phone ?? '' },
    schema({
      name: [rules.required(t('admin.messages.name')), (v) => (v.trim().length > CONTACT_NAME_LIMIT ? k('nameTooLong', { count: CONTACT_NAME_LIMIT }) : '')],
      phone: [rules.required(t('auth.fields.phone')), (v) => (!PHONE_PATTERN.test(v.trim()) ? t('validation.phoneInvalid') : '')],
    }),
  )

  const bookings = useMemo(() => (restaurant ? upcomingBookings(db.reservations, restaurant.id, today()) : []), [db, version, restaurant]) // eslint-disable-line react-hooks/exhaustive-deps
  const booking = bookings.find((b) => b.id === reservationId) ?? bookings[0]
  const hours = restaurant?.settings?.hours ?? null
  const timeError = type === 'pickup' && when === 'later' ? pickupTimeError(time, { now: new Date(now), hours }) : ''

  if (!cart.count) return <Navigate to="/eat/cart" replace />

  const fulfilment = type === 'table' && booking ? { type: 'table', reservationId: booking.id } : { type: 'pickup', time: when === 'later' ? time : '' }
  const fulfilmentLabel =
    fulfilment.type === 'table'
      ? k('atTableSummary', { date: formatDate(booking.reservation_date, { weekday: 'short', month: 'short', day: 'numeric' }), time: formatTime(booking.start_time) })
      : fulfilment.time
        ? k('pickupAtSummary', { time: formatTime(fulfilment.time) })
        : k('pickupAsap')

  const next = () => {
    setError('')
    if (step === 0) {
      if (timeError) return setTimeTouched(true)
      return setStep(1)
    }
    if (step === 1) form.handleSubmit(() => setStep(2))({ preventDefault() {} })
  }

  const place = async () => {
    // One order per click, even if the button is pressed twice before it disables.
    if (busy.current || !checked.ready) return
    busy.current = true
    setPlacing(true)
    setError('')
    const order = await attempt(
      () =>
        actions.placeOrder(cart.restaurantId, {
          notes: orderNotes({ note: cart.notes, fulfilment, contactName: form.values.name, phone: form.values.phone }),
          reservation_id: fulfilment.type === 'table' ? fulfilment.reservationId : null,
          items: cart.lines.map((l) => ({ menu_item_id: l.id, quantity: l.quantity })),
        }),
      { setErrors: (e) => setError(e.detail ?? Object.values(e)[0]) },
    )
    // The order stands even if MoMo fails; the guest can retry from the order page. The
    // request goes out before the cart is cleared, so the empty-cart redirect cannot run first.
    if (order && momo) await attempt(() => actions.startMomoPayment(order.id, form.values.phone.trim()), { toast })
    busy.current = false
    setPlacing(false)
    if (order) {
      cart.clear()
      toast.success(k('placed'), k('placedBody', { name: restaurant?.name ?? '' }))
      navigate(`/eat/orders/${order.id}?placed=1`, { replace: true })
    } else {
      setError((e) => e || t('ui.errors.generic'))
    }
  }

  const timeMessage = timeTouched && timeError ? k(`timeErrors.${timeError}`) : ''

  return (
    <>
      <PageHeader breadcrumbs={[{ label: t('customer.cart.title'), to: '/eat/cart' }, { label: k('title') }]} title={k('title')} description={restaurant?.name} />
      <Stepper steps={STEPS.map((s) => k(`steps.${s}`))} current={step} onSelect={setStep} />
      <div className="r-layout" style={{ marginTop: 'var(--space-6)' }}>
        <div className="stack" style={{ '--gap': '20px' }}>
          <CartProblems checked={checked} />

          {step === 0 && (
            <Card title={k('howTitle')}>
              <div className="stack">
                {bookings.length > 0 && (
                  <SegmentedControl
                    label={k('howTitle')}
                    value={type}
                    onChange={setType}
                    options={[
                      { value: 'pickup', label: k('pickup') },
                      { value: 'table', label: k('atTable') },
                    ]}
                  />
                )}
                {type === 'pickup' ? (
                  <>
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
                      <Field label={k('pickupAt')} required error={timeMessage} hint={k('pickupAtHint')}>
                        <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} onBlur={() => setTimeTouched(true)} style={{ maxWidth: 180 }} />
                      </Field>
                    )}
                  </>
                ) : (
                  <Field label={k('booking')} hint={k('bookingHint')}>
                    <div className="stack" role="radiogroup" aria-label={k('booking')} style={{ '--gap': '8px' }}>
                      {bookings.map((b) => (
                        <label key={b.id} className="choice-row">
                          <input type="radio" name="booking" checked={booking?.id === b.id} onChange={() => setReservationId(b.id)} />
                          <span>
                            <span className="strong">{formatDate(b.reservation_date, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
                            <span className="text-sm text-muted"> · {formatTime(b.start_time)} · {t('business.guests', { count: b.party_size })}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  </Field>
                )}
              </div>
            </Card>
          )}

          {step === 1 && (
            <Card title={k('details')}>
              <form
                className="form-grid form-grid--2"
                noValidate
                onSubmit={(e) => {
                  e.preventDefault()
                  next()
                }}
              >
                <Field label={t('admin.messages.name')} required error={form.errors.name}>
                  <Input autoComplete="name" maxLength={CONTACT_NAME_LIMIT} {...form.bind('name')} />
                </Field>
                <Field label={t('auth.fields.phone')} required error={form.errors.phone} hint={k('phoneHint')}>
                  <Input type="tel" autoComplete="tel" inputMode="tel" maxLength={20} {...form.bind('phone')} />
                </Field>
                <button type="submit" hidden aria-hidden tabIndex={-1} />
              </form>
            </Card>
          )}

          {step === 2 && (
            <>
              <Card title={k('reviewTitle')}>
                <DetailList
                  items={[
                    [t('admin.restaurants.col.restaurant'), restaurant?.name],
                    [k('howTitle'), fulfilmentLabel],
                    [k('contact'), `${form.values.name.trim()} · ${form.values.phone.trim()}`],
                    [t('customer.cart.notes'), cart.notes.trim() || '—'],
                  ]}
                />
                <ul className="line-items" style={{ marginTop: 16 }} aria-label={k('items')}>
                  {check.lines.map((l) => (
                    <li key={l.id} className="row row--between text-sm" style={{ padding: '8px 0', borderBottom: '1px solid var(--color-line)' }}>
                      <span>
                        {l.quantity}× {l.name}
                      </span>
                      <span className="tabular">{formatMoney(l.currentPrice * l.quantity)}</span>
                    </li>
                  ))}
                </ul>
                <div className="row" style={{ marginTop: 12 }}>
                  <Link to="/eat/cart" className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
                    {k('editOrder')}
                  </Link>
                </div>
              </Card>
              <Card title={k('payment')}>
                <div className="stack">
                  {platform.momoEnabled && (
                    <SegmentedControl
                      label={k('payment')}
                      value={payWith}
                      onChange={setPayWith}
                      options={[
                        { value: 'restaurant', label: k('payAtRestaurant') },
                        { value: 'momo', label: k('payMomo') },
                      ]}
                    />
                  )}
                  {momo ? (
                    <Alert tone="info" title={k('payMomo')}>
                      {k('payMomoBody', { phone: form.values.phone.trim() })}
                    </Alert>
                  ) : (
                    <Alert tone="info" title={k('payAtRestaurant')}>
                      {k('payBody')}
                    </Alert>
                  )}
                </div>
              </Card>
            </>
          )}

          {error && (
            <Alert tone="danger" title={k('failed')}>
              {error}
            </Alert>
          )}

          <div className="row row--wrap checkout-nav">
            {step > 0 ? (
              <Button variant="ghost" icon="arrowLeft" onClick={() => setStep(step - 1)} disabled={placing}>
                {k('back')}
              </Button>
            ) : (
              <ButtonLink variant="ghost" icon="arrowLeft" to="/eat/cart">
                {t('customer.cart.title')}
              </ButtonLink>
            )}
            <span className="spacer" />
            {step < 2 && (
              <Button trailingIcon="arrowRight" onClick={next}>
                {k('continue')}
              </Button>
            )}
          </div>
        </div>
        <aside className="r-layout__aside">
          <OrderSummary check={check}>
            {step === 2 ? (
              <>
                <Button block size="lg" loading={placing} disabled={!checked.ready || placing} onClick={place}>
                  {placing ? k('placing') : k(momo ? 'placeAndPay' : 'place', { amount: formatMoney(check.subtotal) })}
                </Button>
                <p className="text-xs text-subtle" style={{ marginTop: 12 }}>{k('agree')}</p>
              </>
            ) : (
              <p className="text-sm text-muted">{k('stepHint', { count: STEPS.length - step })}</p>
            )}
          </OrderSummary>
        </aside>
      </div>
    </>
  )
}
