import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, ConfirmDialog, DetailList, EmptyState, Field, Icon, Input, Modal, PageHeader, SegmentedControl, Select, StatusBadge, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatDate, formatTime, today } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'

export function Reservations() {
  const { db, version, user, actions } = useData()
  const toast = useToast()
  const [filter, setFilter] = useState('upcoming')
  const [cancelling, setCancelling] = useState(null)
  const [moving, setMoving] = useState(null)
  const mine = useMemo(() => db.reservations.filter((r) => r.customer_id === user.id), [db, version, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const upcoming = mine.filter((r) => r.reservation_date >= today() && ['pending', 'confirmed'].includes(r.status)).sort((a, b) => `${a.reservation_date}${a.start_time}`.localeCompare(`${b.reservation_date}${b.start_time}`))
  const past = mine.filter((r) => !upcoming.includes(r)).sort((a, b) => b.reservation_date.localeCompare(a.reservation_date))
  const list = filter === 'upcoming' ? upcoming : past

  return (
    <>
      <PageHeader title="My reservations" actions={<ButtonLink to="/eat/discover?bookable=1" icon="plus">New booking</ButtonLink>} />
      <SegmentedControl
        label="Filter reservations"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'upcoming', label: 'Upcoming', count: upcoming.length },
          { value: 'past', label: 'Past & cancelled', count: past.length },
        ]}
      />
      <div className="grid grid--2" style={{ marginTop: 20 }}>
        {list.map((r) => {
          const restaurant = db.restaurants.find((x) => x.id === r.restaurant_id)
          const cancellable = ['pending', 'confirmed'].includes(r.status) && r.reservation_date >= today()
          return (
            <div key={r.id} className="c-list-card" style={{ alignItems: 'flex-start' }}>
              <span className="thumb">
                <Media src={restaurant?.listing?.image} />
              </span>
              <div className="spacer" style={{ minWidth: 0 }}>
                <div className="row row--between">
                  <Link to={`/eat/reservations/${r.id}`} className="strong truncate">{restaurant?.name}</Link>
                  <StatusBadge status={r.status} />
                </div>
                <p className="text-sm text-muted">
                  {formatDate(r.reservation_date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(r.start_time)} · {r.party_size} guests
                </p>
                <div className="row" style={{ marginTop: 10, '--gap': '6px' }}>
                  <ButtonLink to={`/eat/reservations/${r.id}`} size="sm" variant="secondary">
                    Details
                  </ButtonLink>
                  {cancellable && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setMoving(r)}>
                        Change
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>
                        Cancel
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {list.length === 0 && (
        <EmptyState icon="calendar" title={filter === 'upcoming' ? 'No upcoming reservations' : 'No past reservations'} action={<ButtonLink to="/eat/discover?bookable=1">Find a table</ButtonLink>} />
      )}
      {moving && <RescheduleModal key={moving.id} reservation={moving} onClose={() => setMoving(null)} />}
      <ConfirmDialog
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        onConfirm={() => {
          attempt(() => actions.cancelMyReservation(cancelling.id), { toast, success: 'Reservation cancelled' })
          setCancelling(null)
        }}
        title="Cancel this reservation?"
        body={cancelling && `${formatDate(cancelling.reservation_date, { weekday: 'long', month: 'long', day: 'numeric' })} at ${formatTime(cancelling.start_time)}. The table is released for other guests.`}
        confirmLabel="Cancel reservation"
      />
    </>
  )
}

/** Move a booking to another date, time or party size; the restaurant may need to confirm it again. */
function RescheduleModal({ reservation, onClose }) {
  const { actions } = useData()
  const toast = useToast()
  const [date, setDate] = useState(reservation.reservation_date)
  const [party, setParty] = useState(reservation.party_size)
  const [time, setTime] = useState(String(reservation.start_time).slice(0, 5))
  const [found, setFound] = useState({ key: '', slots: [] })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { loadRescheduleAvailability } = actions
  useEffect(() => {
    let cancelled = false
    const key = `${date}|${party}`
    loadRescheduleAvailability(reservation.id, date, party)
      .then((s) => !cancelled && setFound({ key, slots: s }))
      .catch((err) => {
        if (cancelled) return
        setFound({ key, slots: [] })
        setError(err.message)
      })
    return () => {
      cancelled = true
    }
  }, [loadRescheduleAvailability, reservation.id, date, party])
  const slots = found.key === `${date}|${party}` ? found.slots : null
  const free = (slots ?? []).filter((s) => s.available)
  const chosen = free.some((s) => s.time === time) ? time : ''
  const save = async () => {
    setError('')
    setBusy(true)
    const ok = await attempt(() => actions.rescheduleReservation(reservation.id, { reservation_date: date, start_time: chosen, party_size: Number(party) }), {
      toast,
      setErrors: (e) => setError(e.detail ?? Object.values(e)[0]),
      success: ['Booking changed', 'The restaurant may need to confirm the new time.'],
    })
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Change your booking"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep as is
          </Button>
          <Button onClick={save} loading={busy} disabled={!chosen}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="stack">
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="form-grid form-grid--2">
          <Field label="Date">
            <Input type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Guests">
            <Select value={party} onChange={(e) => setParty(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'guest' : 'guests'}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Time">
          {slots === null ? (
            <p className="text-sm text-muted">Checking free tables…</p>
          ) : free.length === 0 ? (
            <p className="text-sm text-muted">No free tables that day for {party}. Try another date.</p>
          ) : (
            <Select value={chosen} onChange={(e) => setTime(e.target.value)}>
              <option value="" disabled>
                Choose a time
              </option>
              {free.map((s) => (
                <option key={s.time} value={s.time}>
                  {formatTime(s.time)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Modal>
  )
}

export function ReservationConfirmation() {
  const { reservationId } = useParams()
  const { db, user } = useData()
  const r = db.reservations.find((x) => x.id === Number(reservationId) && x.customer_id === user.id)
  if (!r) return <EmptyState icon="calendar" title="Reservation not found" action={<ButtonLink to="/eat/reservations" variant="secondary">My reservations</ButtonLink>} />
  const restaurant = db.restaurants.find((x) => x.id === r.restaurant_id)
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <div className="confirm-hero">
        <span className="confirm-hero__icon">
          <Icon name={r.status === 'cancelled' ? 'x' : 'check'} size={34} />
        </span>
        <h1 className="c-greeting">{{ pending: 'Request sent', confirmed: 'Table confirmed', completed: 'Thanks for visiting', cancelled: 'Reservation cancelled' }[r.status]}</h1>
        <p className="text-muted">
          {r.status === 'pending'
            ? `${restaurant?.name} will confirm shortly. We will let you know.`
            : r.status === 'confirmed'
              ? 'Your table is confirmed. See you soon.'
              : r.status === 'completed'
                ? `We hope you enjoyed ${restaurant?.name}.`
                : 'This booking is no longer active.'}
        </p>
      </div>
      <div className="ticket-card">
        <div style={{ padding: 20 }}>
          <div className="row row--between" style={{ marginBottom: 16 }}>
            <h2 className="card__title">{restaurant?.name}</h2>
            <StatusBadge status={r.status} />
          </div>
          <DetailList
            items={[
              ['Date', formatDate(r.reservation_date, { weekday: 'long', month: 'long', day: 'numeric' })],
              ['Time', `${formatTime(r.start_time)} – ${formatTime(r.end_time)}`],
              ['Guests', r.party_size],
              ['Address', restaurant?.address],
              ['Notes', r.notes || '—'],
            ]}
          />
        </div>
        <div className="ticket-card__stub row row--between">
          <span className="text-sm text-muted">Booking reference</span>
          <span className="mono strong">RES-{r.id}</span>
        </div>
      </div>
      {r.status === 'pending' && (
        <div style={{ marginTop: 16 }}>
          <Alert tone="info">You can cancel free of charge from My reservations until your booking time.</Alert>
        </div>
      )}
      <div className="row row--wrap" style={{ marginTop: 20, justifyContent: 'center' }}>
        <ButtonLink to="/eat/reservations" variant="secondary">
          My reservations
        </ButtonLink>
        <ButtonLink to={`/eat/r/${r.restaurant_id}`}>View menu</ButtonLink>
      </div>
    </div>
  )
}
