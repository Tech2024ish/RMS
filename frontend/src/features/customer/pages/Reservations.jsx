import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, ConfirmDialog, DetailList, EmptyState, Field, Icon, Input, Modal, PageHeader, SegmentedControl, Select, StatusBadge, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatDate, formatTime, today } from '../../../utils/format'
import { Media } from '../components/RestaurantCard'
import { ListSkeleton, LoadFailed } from '../components/GuestUI'
import { useT } from '../../../i18n/I18nProvider'

// Confirmation-page headings: customer.reservations.hero.<status>.{title,body}; any other state uses 'other'.
const HERO_STATES = ['pending', 'confirmed', 'completed', 'cancelled']

export function Reservations() {
  const { db, version, user, actions } = useData()
  const { t, k } = useT('customer.reservations')
  const toast = useToast()
  const [filter, setFilter] = useState('upcoming')
  const [cancelling, setCancelling] = useState(null)
  const [busy, setBusy] = useState(false)
  const [moving, setMoving] = useState(null)
  const mine = useMemo(() => db.reservations.filter((r) => r.customer_id === user.id), [db, version, user]) // eslint-disable-line react-hooks/exhaustive-deps
  const upcoming = mine.filter((r) => r.reservation_date >= today() && ['pending', 'confirmed'].includes(r.status)).sort((a, b) => `${a.reservation_date}${a.start_time}`.localeCompare(`${b.reservation_date}${b.start_time}`))
  const past = mine.filter((r) => !upcoming.includes(r)).sort((a, b) => b.reservation_date.localeCompare(a.reservation_date))
  const list = filter === 'upcoming' ? upcoming : past

  return (
    <>
      <PageHeader title={k('title')} actions={<ButtonLink to="/eat/discover?bookable=1" icon="plus">{k('new')}</ButtonLink>} />
      <SegmentedControl
        label={k('filter')}
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'upcoming', label: k('upcoming'), count: upcoming.length },
          { value: 'past', label: k('past'), count: past.length },
        ]}
      />
      {!db.mineLoaded && (
        <div style={{ marginTop: 20 }}>{db.mineError ? <LoadFailed onRetry={() => actions.loadMine().catch(() => {})} /> : <ListSkeleton rows={2} />}</div>
      )}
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
                  {formatDate(r.reservation_date, { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(r.start_time)} · {t('business.guests', { count: r.party_size })}
                </p>
                <div className="row" style={{ marginTop: 10, '--gap': '6px' }}>
                  <ButtonLink to={`/eat/reservations/${r.id}`} size="sm" variant="secondary">
                    {t('customer.orders.details')}
                  </ButtonLink>
                  {cancellable && (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => setMoving(r)}>
                        {k('change')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setCancelling(r)}>
                        {t('ui.cancel')}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
      {db.mineLoaded && list.length === 0 && (
        <EmptyState icon="calendar" title={filter === 'upcoming' ? k('noUpcoming') : k('noPast')} action={<ButtonLink to="/eat/discover?bookable=1">{t('customer.restaurant.findTable')}</ButtonLink>} />
      )}
      {moving && <RescheduleModal key={moving.id} reservation={moving} onClose={() => setMoving(null)} />}
      <ConfirmDialog
        open={Boolean(cancelling)}
        loading={busy}
        onClose={() => setCancelling(null)}
        onConfirm={async () => {
          setBusy(true)
          await attempt(() => actions.cancelMyReservation(cancelling.id), { toast, success: k('cancelled') })
          setBusy(false)
          setCancelling(null)
        }}
        title={k('cancelTitle')}
        body={cancelling && k('cancelBody', { date: formatDate(cancelling.reservation_date, { weekday: 'long', month: 'long', day: 'numeric' }), time: formatTime(cancelling.start_time) })}
        confirmLabel={k('cancelConfirm')}
      />
    </>
  )
}

/** Move a booking to another date, time or party size; the restaurant may need to confirm it again. */
function RescheduleModal({ reservation, onClose }) {
  const { actions } = useData()
  const { t, k } = useT('customer.reservations')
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
      success: [k('changed'), k('changedBody')],
    })
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={k('changeTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {k('keep')}
          </Button>
          <Button onClick={save} loading={busy} disabled={!chosen}>
            {t('ui.saveChanges')}
          </Button>
        </>
      }
    >
      <div className="stack">
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="form-grid form-grid--2">
          <Field label={t('customer.book.date')}>
            <Input type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={t('customer.book.guests')}>
            <Select value={party} onChange={(e) => setParty(Number(e.target.value))}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {t('business.guests', { count: n })}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={t('customer.book.time')}>
          {slots === null ? (
            <p className="text-sm text-muted">{k('checking')}</p>
          ) : free.length === 0 ? (
            <p className="text-sm text-muted">{k('noTables', { count: party })}</p>
          ) : (
            <Select value={chosen} onChange={(e) => setTime(e.target.value)}>
              <option value="" disabled>
                {k('chooseTime')}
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
  const { db, user, actions } = useData()
  const { t, k } = useT('customer.reservations')
  const r = db.reservations.find((x) => x.id === Number(reservationId) && x.customer_id === user.id)
  if (!r && !db.mineLoaded) return db.mineError ? <LoadFailed onRetry={() => actions.loadMine().catch(() => {})} /> : <ListSkeleton rows={1} />
  if (!r) return <EmptyState icon="calendar" title={k('notFound')} action={<ButtonLink to="/eat/reservations" variant="secondary">{k('title')}</ButtonLink>} />
  const restaurant = db.restaurants.find((x) => x.id === r.restaurant_id)
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <div className="confirm-hero">
        <span className="confirm-hero__icon">
          <Icon name={r.status === 'cancelled' ? 'x' : 'check'} size={34} />
        </span>
        <h1 className="c-greeting">{k(`hero.${HERO_STATES.includes(r.status) ? r.status : 'other'}.title`)}</h1>
        <p className="text-muted">{k(`hero.${HERO_STATES.includes(r.status) ? r.status : 'other'}.body`, { name: restaurant?.name ?? '' })}</p>
      </div>
      <div className="ticket-card">
        <div style={{ padding: 20 }}>
          <div className="row row--between" style={{ marginBottom: 16 }}>
            <h2 className="card__title">{restaurant?.name}</h2>
            <StatusBadge status={r.status} />
          </div>
          <DetailList
            items={[
              [t('customer.book.date'), formatDate(r.reservation_date, { weekday: 'long', month: 'long', day: 'numeric' })],
              [t('customer.book.time'), `${formatTime(r.start_time)} – ${formatTime(r.end_time)}`],
              [t('customer.book.guests'), r.party_size],
              ...(restaurant?.address ? [[t('customer.orders.address'), restaurant.address]] : []),
              ...(restaurant?.phone ? [[t('auth.fields.phone'), <a key="p" href={`tel:${restaurant.phone}`}>{restaurant.phone}</a>]] : []),
              [k('notes'), r.notes || '—'],
            ]}
          />
        </div>
        <div className="ticket-card__stub row row--between">
          <span className="text-sm text-muted">{k('reference')}</span>
          <span className="mono strong">RES-{r.id}</span>
        </div>
      </div>
      {r.status === 'pending' && (
        <div style={{ marginTop: 16 }}>
          <Alert tone="info">{k('freeCancel')}</Alert>
        </div>
      )}
      <div className="row row--wrap" style={{ marginTop: 20, justifyContent: 'center' }}>
        <ButtonLink to="/eat/reservations" variant="secondary">
          {k('title')}
        </ButtonLink>
        <ButtonLink to={`/eat/r/${r.restaurant_id}`}>{['pending', 'confirmed'].includes(r.status) && restaurant?.accepts_online_orders !== false ? k('preOrder') : k('viewMenu')}</ButtonLink>
      </div>
    </div>
  )
}
