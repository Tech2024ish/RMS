import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, DetailList, EmptyState, Field, Input, PageHeader, PageLoader, Select, Skeleton, Textarea, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { availability, publicRestaurants } from '../../../data/selectors'
import { addDays, formatDate, formatTime, formatWeekday, parseDate, toISODate, today } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'
import { LoadFailed, OpenStatus } from '../components/GuestUI'
import { useT } from '../../../i18n/I18nProvider'
import { translate } from '../../../i18n/runtime'

const NOTES_LIMIT = 500
const LARGE_PARTIES = Array.from({ length: 12 }, (_, i) => i + 9)

function SlotGroup({ title, items, selected, onSelect }) {
  if (!items.length) return null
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
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState('')
  const [attemptNo, setAttemptNo] = useState(0)

  const restaurant = useMemo(() => publicRestaurants(db).find((r) => r.id === rid), [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const slotKey = `${rid}|${date}|${party}`
  const slotsLoaded = Boolean(db.availability && slotKey in db.availability)
  const slots = useMemo(() => availability(db, rid, date, party), [db, version, rid, date, party]) // eslint-disable-line react-hooks/exhaustive-deps
  const { loadAvailability } = actions
  useEffect(() => {
    loadAvailability?.(rid, date, party).then(
      () => setFailed(''),
      () => setFailed(`${rid}|${date}|${party}`),
    )
  }, [loadAvailability, rid, date, party, attemptNo])

  if (!restaurant) {
    if (!db.restaurantsLoaded) return db.restaurantsError ? <LoadFailed onRetry={() => actions.loadRestaurants().catch(() => {})} /> : <PageLoader />
    return <EmptyState icon="store" title={t('admin.restaurants.notFound')} action={<ButtonLink to="/eat/discover" variant="secondary">{t('customer.nav.discover')}</ButtonLink>} />
  }
  if (!restaurant.accepts_reservations) {
    return <EmptyState icon="calendar" title={k('noReservations', { name: restaurant.name })} body={k('walkIn')} action={<ButtonLink to={`/eat/r/${rid}`} variant="secondary">{k('back')}</ButtonLink>} />
  }

  const days = Array.from({ length: 14 }, (_, i) => toISODate(addDays(parseDate(today()), i)))
  const lunch = slots.filter((s) => s.time < '16:00')
  const dinner = slots.filter((s) => s.time >= '16:00')
  const none = slotsLoaded && slots.every((s) => !s.available)
  const minutes = Number(restaurant.booking_duration_minutes) || 0
  const heldFor = minutes % 60 === 0 ? k('hours', { count: minutes / 60 }) : k('minutes', { count: minutes })

  const book = async () => {
    if (busy) return
    if (!time) return setError(k('chooseTime'))
    setBusy(true)
    setError('')
    const res = await attempt(() => actions.bookTable(rid, { reservation_date: date, start_time: time, party_size: party, notes: notes.trim() }), {
      toast,
      setErrors: (e) => setError(e.detail ?? Object.values(e)[0]),
    })
    setBusy(false)
    if (res) navigate(`/eat/reservations/${res.id}`, { replace: true })
  }

  let slotView
  if (failed === slotKey && !slotsLoaded) {
    slotView = <LoadFailed title={k('availabilityFailed')} body={k('availabilityFailedBody')} onRetry={() => setAttemptNo((n) => n + 1)} />
  } else if (!slotsLoaded) {
    slotView = (
      <div className="slot-grid" role="status" aria-label={k('checking')}>
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} height={44} />
        ))}
      </div>
    )
  } else if (none) {
    slotView = <Alert tone="warning" title={k('full')}>{k('fullBody', { count: party })}</Alert>
  } else {
    slotView = (
      <>
        <SlotGroup title={k('lunch')} items={lunch} selected={time} onSelect={(v) => [setTime(v), setError('')]} />
        <SlotGroup title={k('dinner')} items={dinner} selected={time} onSelect={(v) => [setTime(v), setError('')]} />
      </>
    )
  }

  return (
    <>
      <PageHeader breadcrumbs={[{ label: restaurant.name, to: `/eat/r/${rid}` }, { label: t('customer.restaurant.book') }]} title={t('customer.restaurant.book')} description={[restaurant.name, restaurant.address].filter(Boolean).join(' · ')} />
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
              <Select value={party > 8 ? party : ''} onChange={(e) => e.target.value && [setParty(Number(e.target.value)), setTime('')]} aria-label={k('largerParty')} className={party > 8 ? 'is-selected' : undefined}>
                <option value="">{k('more')}</option>
                {LARGE_PARTIES.map((n) => (
                  <option key={n} value={n}>
                    {t('business.guests', { count: n })}
                  </option>
                ))}
              </Select>
            </div>
            <p className="field__hint" style={{ marginTop: 8 }}>{restaurant.phone ? k('largeGroups', { phone: restaurant.phone }) : k('largeGroupsNoPhone')}</p>
          </section>
          <section className="stack">
            <h2 className="c-section__title">{k('step.time')}</h2>
            {slotView}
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
                <Textarea rows={3} maxLength={NOTES_LIMIT} value={notes} onChange={(e) => setNotes(e.target.value)} />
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
            <OpenStatus hours={restaurant.settings?.hours} />
            <div style={{ margin: '16px 0' }}>
              <DetailList
                items={[
                  [k('date'), formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })],
                  [k('guests'), party],
                  [k('time'), time ? formatTime(time) : '—'],
                  ...(minutes ? [[k('heldFor'), heldFor]] : []),
                ]}
              />
            </div>
            {error && <div style={{ marginBottom: 12 }}><Alert tone="danger">{error}</Alert></div>}
            <Button block size="lg" onClick={book} disabled={!time} loading={busy}>
              {k('request')}
            </Button>
            <p className="text-xs text-subtle" style={{ marginTop: 12 }}>{k('free')}</p>
          </Card>
        </aside>
      </div>
    </>
  )
}
