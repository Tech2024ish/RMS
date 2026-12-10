import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, DetailList, EmptyState, Field, Input, PageHeader, Textarea, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { availability, publicRestaurants } from '../../../data/selectors'
import { addDays, formatDate, formatTime, formatWeekday, parseDate, toISODate, today } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'
import { useT } from '../../../i18n/I18nProvider'
import { translate } from '../../../i18n/runtime'

function SlotGroup({ title, items, selected, onSelect }) {
  return (
    <div>
      <p className="field__label" style={{ marginBottom: 8 }}>{title}</p>
      <div className="slot-grid">
        {items.map((s) => (
          <button
            key={s.time}
            type="button"
            className="slot"
            disabled={!s.available}
            aria-pressed={selected === s.time}
            aria-label={s.available ? formatTime(s.time) : translate('customer.book.slotUnavailable', { time: formatTime(s.time) })}
            onClick={() => onSelect(s.time)}
          >
            {formatTime(s.time)}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function Book() {
  const { restaurantId } = useParams()
  const { db, version, user, actions } = useData()
  const { t, k } = useT('customer.book')
  const navigate = useNavigate()
  const toast = useToast()
  const rid = Number(restaurantId)
  const [date, setDate] = useState(today())
  const [party, setParty] = useState(2)
  const [time, setTime] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const restaurant = useMemo(() => publicRestaurants(db).find((r) => r.id === rid), [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const slots = useMemo(() => availability(db, rid, date, party), [db, version, rid, date, party]) // eslint-disable-line react-hooks/exhaustive-deps
  const { loadAvailability } = actions
  useEffect(() => {
    loadAvailability?.(rid, date, party).catch(() => setError(translate('customer.book.availabilityFailed')))
  }, [loadAvailability, rid, date, party])

  if (!restaurant) return <EmptyState icon="store" title={t('admin.restaurants.notFound')} action={<ButtonLink to="/eat/discover" variant="secondary">{t('customer.nav.discover')}</ButtonLink>} />
  if (!restaurant.accepts_reservations) {
    return <EmptyState icon="calendar" title={k('noReservations', { name: restaurant.name })} body={k('walkIn')} action={<ButtonLink to={`/eat/r/${rid}`} variant="secondary">{k('back')}</ButtonLink>} />
  }

  const days = Array.from({ length: 14 }, (_, i) => toISODate(addDays(parseDate(today()), i)))
  const lunch = slots.filter((s) => s.time < '16:00')
  const dinner = slots.filter((s) => s.time >= '16:00')
  const none = slots.every((s) => !s.available)

  const book = async () => {
    if (!time) return setError(k('chooseTime'))
    const res = await attempt(() => actions.bookTable(rid, { reservation_date: date, start_time: time, party_size: party, notes }), {
      toast,
      setErrors: (e) => setError(Object.values(e)[0]),
    })
    if (res) navigate(`/eat/reservations/${res.id}`, { replace: true })
  }

  return (
    <>
      <PageHeader breadcrumbs={[{ label: restaurant.name, to: `/eat/r/${rid}` }, { label: t('customer.restaurant.book') }]} title={t('customer.restaurant.book')} description={`${restaurant.name} · ${restaurant.address}`} />
      <div className="r-layout" style={{ marginTop: 0 }}>
        <div className="stack" style={{ '--gap': '28px' }}>
          <section>
            <h2 className="c-section__title" style={{ marginBottom: 12 }}>{k('step.date')}</h2>
            <div className="date-strip chips" role="group" aria-label={k('date')}>
              {days.map((d) => (
                <button key={d} type="button" className="chip" aria-pressed={d === date} onClick={() => [setDate(d), setTime('')]} style={{ height: 56, flexDirection: 'column', gap: 0, justifyContent: 'center' }}>
                  <span className="text-xs">{d === today() ? k('today') : formatWeekday(d).split(',')[0]}</span>
                  <span className="strong">{formatDate(d, { month: 'short', day: 'numeric' })}</span>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2 className="c-section__title" style={{ marginBottom: 12 }}>{k('step.party')}</h2>
            <div className="party-picker" role="group" aria-label={k('party')}>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button key={n} type="button" aria-pressed={party === n} onClick={() => [setParty(n), setTime('')]} aria-label={t('business.guests', { count: n })}>
                  {n}
                </button>
              ))}
            </div>
            <p className="field__hint" style={{ marginTop: 8 }}>{k('largeGroups', { phone: restaurant.phone })}</p>
          </section>
          <section className="stack">
            <h2 className="c-section__title">{k('step.time')}</h2>
            {none ? (
              <Alert tone="warning" title={k('full')}>{k('fullBody', { count: party })}</Alert>
            ) : (
              <>
                <SlotGroup title={k('lunch')} items={lunch} selected={time} onSelect={(v) => [setTime(v), setError('')]} />
                <SlotGroup title={k('dinner')} items={dinner} selected={time} onSelect={(v) => [setTime(v), setError('')]} />
              </>
            )}
          </section>
          <section>
            <h2 className="c-section__title" style={{ marginBottom: 12 }}>{k('step.details')}</h2>
            <div className="form-grid form-grid--2">
              <Field label={t('admin.messages.name')}>
                <Input value={`${user.first_name} ${user.last_name}`.trim()} disabled />
              </Field>
              <Field label={t('auth.fields.email')}>
                <Input value={user.email} disabled />
              </Field>
              <Field label={k('requests')} hint={k('requestsHint')} className="span-2">
                <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </Field>
            </div>
          </section>
        </div>
        <aside className="r-layout__aside">
          <Card>
            <div className="thumb" style={{ width: '100%', height: 140, marginBottom: 16 }}>
              <Media src={restaurant.image} />
            </div>
            <h2 className="card__title">{restaurant.name}</h2>
            <div style={{ margin: '16px 0' }}>
              <DetailList
                items={[
                  [k('date'), formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })],
                  [k('guests'), party],
                  [k('time'), time ? formatTime(time) : '—'],
                  [k('heldFor'), k('twoHours')],
                ]}
              />
            </div>
            {error && <div style={{ marginBottom: 12 }}><Alert tone="danger">{error}</Alert></div>}
            <Button block size="lg" onClick={book} disabled={!time}>
              {k('request')}
            </Button>
            <p className="text-xs text-subtle" style={{ marginTop: 12 }}>{k('free')}</p>
          </Card>
        </aside>
      </div>
    </>
  )
}
