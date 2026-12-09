import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, DetailList, EmptyState, Field, Input, PageHeader, Textarea, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { availability, publicRestaurants } from '../../../data/selectors'
import { addDays, formatDate, formatTime, formatWeekday, parseDate, toISODate, today } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'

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
            aria-label={`${formatTime(s.time)}${s.available ? '' : ', unavailable'}`}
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
    loadAvailability?.(rid, date, party).catch(() => setError('Could not load availability. Please try again.'))
  }, [loadAvailability, rid, date, party])

  if (!restaurant) return <EmptyState icon="store" title="Restaurant not found" action={<ButtonLink to="/eat/discover" variant="secondary">Discover</ButtonLink>} />
  if (!restaurant.accepts_reservations) {
    return <EmptyState icon="calendar" title={`${restaurant.name} does not take reservations`} body="Walk in any time during opening hours." action={<ButtonLink to={`/eat/r/${rid}`} variant="secondary">Back to restaurant</ButtonLink>} />
  }

  const days = Array.from({ length: 14 }, (_, i) => toISODate(addDays(parseDate(today()), i)))
  const lunch = slots.filter((s) => s.time < '16:00')
  const dinner = slots.filter((s) => s.time >= '16:00')
  const none = slots.every((s) => !s.available)

  const book = async () => {
    if (!time) return setError('Choose a time to continue.')
    const res = await attempt(() => actions.bookTable(rid, { reservation_date: date, start_time: time, party_size: party, notes }), {
      toast,
      setErrors: (e) => setError(Object.values(e)[0]),
    })
    if (res) navigate(`/eat/reservations/${res.id}`, { replace: true })
  }

  return (
    <>
      <PageHeader breadcrumbs={[{ label: restaurant.name, to: `/eat/r/${rid}` }, { label: 'Book a table' }]} title="Book a table" description={`${restaurant.name} · ${restaurant.address}`} />
      <div className="r-layout" style={{ marginTop: 0 }}>
        <div className="stack" style={{ '--gap': '28px' }}>
          <section>
            <h2 className="c-section__title" style={{ marginBottom: 12 }}>1. Date</h2>
            <div className="date-strip chips" role="group" aria-label="Date">
              {days.map((d) => (
                <button key={d} type="button" className="chip" aria-pressed={d === date} onClick={() => [setDate(d), setTime('')]} style={{ height: 56, flexDirection: 'column', gap: 0, justifyContent: 'center' }}>
                  <span className="text-xs">{d === today() ? 'Today' : formatWeekday(d).split(',')[0]}</span>
                  <span className="strong">{formatDate(d, { month: 'short', day: 'numeric' })}</span>
                </button>
              ))}
            </div>
          </section>
          <section>
            <h2 className="c-section__title" style={{ marginBottom: 12 }}>2. Party size</h2>
            <div className="party-picker" role="group" aria-label="Party size">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <button key={n} type="button" aria-pressed={party === n} onClick={() => [setParty(n), setTime('')]} aria-label={`${n} ${n === 1 ? 'guest' : 'guests'}`}>
                  {n}
                </button>
              ))}
            </div>
            <p className="field__hint" style={{ marginTop: 8 }}>For groups larger than 8, call {restaurant.phone}.</p>
          </section>
          <section className="stack">
            <h2 className="c-section__title">3. Time</h2>
            {none ? (
              <Alert tone="warning" title="Fully booked">No tables for {party} on this day. Try another date or a smaller party.</Alert>
            ) : (
              <>
                <SlotGroup title="Lunch" items={lunch} selected={time} onSelect={(v) => [setTime(v), setError('')]} />
                <SlotGroup title="Dinner" items={dinner} selected={time} onSelect={(v) => [setTime(v), setError('')]} />
              </>
            )}
          </section>
          <section>
            <h2 className="c-section__title" style={{ marginBottom: 12 }}>4. Details</h2>
            <div className="form-grid form-grid--2">
              <Field label="Name">
                <Input value={`${user.first_name} ${user.last_name}`.trim()} disabled />
              </Field>
              <Field label="Email">
                <Input value={user.email} disabled />
              </Field>
              <Field label="Special requests" hint="Allergies, occasions or seating preferences." className="span-2">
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
                  ['Date', formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })],
                  ['Guests', party],
                  ['Time', time ? formatTime(time) : '—'],
                  ['Table held for', '2 hours'],
                ]}
              />
            </div>
            {error && <div style={{ marginBottom: 12 }}><Alert tone="danger">{error}</Alert></div>}
            <Button block size="lg" onClick={book} disabled={!time}>
              Request reservation
            </Button>
            <p className="text-xs text-subtle" style={{ marginTop: 12 }}>Free cancellation until your booking time. No payment is taken.</p>
          </Card>
        </aside>
      </div>
    </>
  )
}
