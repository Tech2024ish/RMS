import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  Drawer,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  QueryState,
  SegmentedControl,
  Select,
  StatCard,
  StatusBadge,
  Textarea,
  rules,
  schema,
  useForm,
  useToast,
} from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { useGateway, useReservationDays, useTables } from '../../../data/gateway'
import { reservationGuest, reservationName as guestName } from '../../../data/selectors'
import { API_MODE } from '../../../api/config'
import { addDays, formatDate, formatTime, formatWeekday, parseDate, toISODate, today } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'

const OPEN_HOUR = 11
const CLOSE_HOUR = 24

function ReservationForm({ open, onClose, onSaved, rid, tables, date }) {
  const gateway = useGateway()
  const toast = useToast()
  const form = useForm(
    { guest_name: '', guest_phone: '', reservation_date: date, start_time: '19:00', end_time: '21:00', party_size: 2, table_id: '', notes: '' },
    schema({
      guest_name: rules.required('Guest name'),
      reservation_date: rules.required('Date'),
      // The API only accepts bookings that start in the future.
      start_time: [rules.required('Start time'), (v, all) => (new Date(`${all.reservation_date}T${v}`) <= new Date() ? 'Choose a time later than now.' : '')],
      end_time: [rules.required('End time'), (v, all) => (v <= all.start_time ? 'End time must be after the start time.' : '')],
      party_size: (v) => (Number(v) < 1 ? 'At least one guest.' : ''),
      table_id: rules.required('Table'),
    }),
  )
  const fitting = tables.filter((t) => t.status !== 'inactive' && t.capacity >= Number(form.values.party_size || 1))
  const [submit, saving] = useSubmit(
    form.handleSubmit(async (values) => {
      // 409: another pending or confirmed booking holds this table; the toast explains.
      const ok = await attempt(() => gateway.createReservation(rid, { ...values, party_size: Number(values.party_size), table_id: Number(values.table_id) }), {
        toast,
        setErrors: form.setErrors,
        success: ['Reservation created', `${values.guest_name}, ${formatDate(values.reservation_date)} at ${formatTime(values.start_time)}`],
      })
      if (ok) {
        onSaved()
        onClose()
      }
    }),
  )
  return (
    <Modal
      open={open}
      onClose={onClose}
      width={600}
      title="New reservation"
      description="For phone or walk-in bookings. New reservations start as pending."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="reservation-form" loading={saving}>
            Create reservation
          </Button>
        </>
      }
    >
      <form id="reservation-form" className="form-grid form-grid--2" onSubmit={submit} noValidate>
        {API_MODE && (
          <div className="span-2">
            <Alert tone="info">The guest’s name and phone are saved at the top of the booking notes. RMS does not store them separately yet.</Alert>
          </div>
        )}
        <Field label="Guest name" required error={form.errors.guest_name}>
          <Input {...form.bind('guest_name')} autoComplete="off" data-autofocus />
        </Field>
        <Field label="Phone" hint="Optional, for confirmations.">
          <Input type="tel" {...form.bind('guest_phone')} />
        </Field>
        <Field label="Date" required error={form.errors.reservation_date}>
          <Input type="date" min={today()} {...form.bind('reservation_date')} />
        </Field>
        <Field label="Party size" required error={form.errors.party_size}>
          <Input type="number" min="1" max="30" {...form.bind('party_size')} />
        </Field>
        <Field label="Start" required error={form.errors.start_time}>
          <Input type="time" {...form.bind('start_time')} />
        </Field>
        <Field label="End" required error={form.errors.end_time}>
          <Input type="time" {...form.bind('end_time')} />
        </Field>
        <Field label="Table" required error={form.errors.table_id} className="span-2" hint={`${fitting.length} tables seat this party.`}>
          <Select {...form.bind('table_id')}>
            <option value="">Choose a table</option>
            {fitting.map((t) => (
              <option key={t.id} value={t.id}>
                Table {t.table_number} · {t.capacity} seats
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Notes" className="span-2" hint="Allergies, occasions, seating requests.">
          <Textarea rows={2} {...form.bind('notes')} />
        </Field>
      </form>
    </Modal>
  )
}

function Timeline({ reservations, tables, onSelect, isToday, db }) {
  const hours = Array.from({ length: CLOSE_HOUR - OPEN_HOUR }, (_, i) => OPEN_HOUR + i)
  const span = (CLOSE_HOUR - OPEN_HOUR) * 60
  const pos = (time) => {
    const [h, m] = time.split(':').map(Number)
    return (((h - OPEN_HOUR) * 60 + m) / span) * 100
  }
  const now = new Date()
  const nowPos = pos(`${now.getHours()}:${now.getMinutes()}`)
  return (
    <div className="timeline">
      <div className="timeline__grid">
        <div className="timeline__hours" style={{ gridTemplateColumns: `repeat(${hours.length}, 1fr)` }}>
          {hours.map((h) => (
            <span key={h}>{formatTime(`${h % 24}:00`)}</span>
          ))}
        </div>
        {tables.map((t) => (
          <div key={t.id} className="timeline__row">
            <span className="timeline__label">
              T{t.table_number} <span className="text-subtle">· {t.capacity}</span>
            </span>
            <div className="timeline__track">
              {reservations
                .filter((r) => r.table_id === t.id)
                .map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`timeline__block timeline__block--${r.status}`}
                    style={{ left: `${pos(r.start_time)}%`, width: `${pos(r.end_time) - pos(r.start_time)}%` }}
                    onClick={() => onSelect(r.id)}
                    title={`${guestName(db, r)} · ${r.party_size} guests`}
                  >
                    {guestName(db, r)} · {r.party_size}
                  </button>
                ))}
              {isToday && nowPos > 0 && nowPos < 100 && <span className="timeline__now" style={{ left: `${nowPos}%` }} aria-hidden />}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function Reservations() {
  const { db } = useData()
  const gateway = useGateway()
  const { rid, allowed } = useWorkspace()
  const canManage = allowed('manageReservations')
  const toast = useToast()
  const [date, setDate] = useState(today())
  const [view, setView] = useState('timeline')
  const [statusFilter, setStatusFilter] = useState('active')
  const [selectedId, setSelectedId] = useState(null)
  const [creating, setCreating] = useState(false)
  const [cancelling, setCancelling] = useState(null)

  const tables = (useTables(rid).data ?? []).filter((t) => t.status !== 'inactive')
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => toISODate(addDays(parseDate(today()), i - 3))), [])
  // The date strip shows these days only, so one load covers every day the page can show.
  const byDay = useReservationDays(rid, days)
  const all = Object.values(byDay.data ?? {}).flat()

  const dayRows = (byDay.data?.[date] ?? []).slice().sort((a, b) => a.start_time.localeCompare(b.start_time))
  const visible = dayRows.filter((r) => (statusFilter === 'active' ? ['pending', 'confirmed'].includes(r.status) : statusFilter === 'all' || r.status === statusFilter))
  const selected = all.find((r) => r.id === selectedId)
  const selectedGuest = selected ? reservationGuest(selected) : null
  const guests = dayRows.filter((r) => r.status !== 'cancelled').reduce((s, r) => s + r.party_size, 0)

  const update = async (r, fields, message) => {
    if (await attempt(() => gateway.updateReservation(rid, r.id, fields), { toast, success: message })) byDay.reload()
  }
  const setStatus = (r, status, message) => update(r, { status }, message)

  return (
    <>
      <PageHeader
        title="Reservations"
        description="Confirm bookings, seat guests and keep the floor moving."
        actions={<Button icon="plus" onClick={() => setCreating(true)}>New reservation</Button>}
      />

      <div className="date-strip" role="group" aria-label="Choose a day" style={{ marginBottom: 20 }}>
        {days.map((d) => {
          const count = all.filter((r) => r.reservation_date === d && r.status !== 'cancelled').length
          return (
            <button key={d} type="button" className="date-pill" aria-pressed={d === date} onClick={() => setDate(d)}>
              {d === today() ? 'Today' : formatWeekday(d).split(',')[0]}
              <strong>{parseDate(d).getDate()}</strong>
              <span className="date-pill__count">{count} booked</span>
            </button>
          )
        })}
      </div>

      <QueryState query={byDay} label="reservations">
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Bookings" icon="calendar" value={dayRows.filter((r) => r.status !== 'cancelled').length} hint={formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })} />
        <StatCard label="Guests expected" icon="users" value={guests} hint="Excluding cancellations" />
        <StatCard label="Awaiting confirmation" icon="clock" value={dayRows.filter((r) => r.status === 'pending').length} hint="Confirm to hold the table" />
        <StatCard label="Cancelled" icon="ban" value={dayRows.filter((r) => r.status === 'cancelled').length} hint="On this day" />
      </div>

      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label="Status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'active', label: 'Upcoming' },
              { value: 'pending', label: 'Pending' },
              { value: 'confirmed', label: 'Confirmed' },
              { value: 'completed', label: 'Completed' },
              { value: 'cancelled', label: 'Cancelled' },
              { value: 'all', label: 'All' },
            ]}
          />
          <span className="spacer" />
          <SegmentedControl
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: 'timeline', label: 'Timeline' },
              { value: 'list', label: 'List' },
            ]}
          />
        </div>
        {visible.length === 0 ? (
          <EmptyState icon="calendar" title="No reservations to show" body="Change the filter or pick another day." action={<Button variant="secondary" icon="plus" onClick={() => setCreating(true)}>New reservation</Button>} />
        ) : view === 'timeline' ? (
          <Timeline reservations={visible} tables={tables} onSelect={setSelectedId} isToday={date === today()} db={db} />
        ) : (
          <DataTable
            caption="Reservations"
            rows={visible}
            onRowClick={(r) => setSelectedId(r.id)}
            columns={[
              { key: 'time', header: 'Time', render: (r) => `${formatTime(r.start_time)} – ${formatTime(r.end_time)}` },
              { key: 'guest', header: 'Guest', primary: true, render: (r) => <span className="strong">{guestName(db, r)}</span> },
              { key: 'party_size', header: 'Party', align: 'right' },
              { key: 'table_number', header: 'Table', render: (r) => `Table ${r.table_number}` },
              { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
              { key: 'notes', header: 'Notes', mobile: false, render: (r) => <span className="text-muted truncate" style={{ maxWidth: 220, display: 'inline-block' }}>{reservationGuest(r).notes || '—'}</span> },
            ]}
          />
        )}
      </Card>
      </QueryState>

      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        title={selected ? guestName(db, selected) : ''}
        description={selected ? `${formatDate(selected.reservation_date, { weekday: 'long', month: 'long', day: 'numeric' })} · ${formatTime(selected.start_time)}` : ''}
        footer={
          selected && (
            <>
              {canManage && ['pending', 'confirmed'].includes(selected.status) && (
                <Button variant="ghost" onClick={() => setCancelling(selected)} style={{ marginRight: 'auto', color: 'var(--color-danger)' }}>
                  Cancel booking
                </Button>
              )}
              {canManage && selected.status === 'pending' && (
                <Button icon="check" onClick={() => setStatus(selected, 'confirmed', 'Reservation confirmed')}>
                  Confirm
                </Button>
              )}
              {canManage && selected.status === 'confirmed' && (
                <Button icon="checkCircle" onClick={() => setStatus(selected, 'completed', 'Reservation completed')}>
                  Mark completed
                </Button>
              )}
            </>
          )
        }
      >
        {selected && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <StatusBadge status={selected.status} />
            <DetailList
              items={[
                ['Party size', `${selected.party_size} guests`],
                ['Table', `Table ${selected.table_number}`],
                ['Time', `${formatTime(selected.start_time)} – ${formatTime(selected.end_time)}`],
                ['Phone', selectedGuest.guest_phone || '—'],
                ['Reference', `RES-${selected.id}`],
                ['Booked', formatDate(selected.created_at)],
              ]}
            />
            <div>
              <p className="field__label" style={{ marginBottom: 6 }}>Notes</p>
              <p className="text-sm text-muted">{selectedGuest.notes || 'No notes.'}</p>
            </div>
            {!canManage && ['pending', 'confirmed'].includes(selected.status) && (
              <p className="text-sm text-muted">A manager or the owner confirms, moves or cancels bookings.</p>
            )}
            {canManage && ['pending', 'confirmed'].includes(selected.status) && (
              <Field label="Move to table">
                <Select
                  value={selected.table_id}
                  onChange={(e) => update(selected, { table_id: Number(e.target.value) }, 'Table changed')}
                >
                  {tables
                    .filter((t) => t.capacity >= selected.party_size)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        Table {t.table_number} · {t.capacity} seats
                      </option>
                    ))}
                </Select>
              </Field>
            )}
          </div>
        )}
      </Drawer>

      {creating && (
        <ReservationForm open onClose={() => setCreating(false)} onSaved={byDay.reload} rid={rid} tables={tables} date={date < today() ? today() : date} />
      )}
      <ConfirmDialog
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        onConfirm={() => {
          setStatus(cancelling, 'cancelled', 'Reservation cancelled')
          setCancelling(null)
        }}
        title="Cancel this reservation?"
        body={cancelling && `${guestName(db, cancelling)}, party of ${cancelling.party_size}. The table becomes available for other guests. This cannot be undone.`}
        confirmLabel="Cancel reservation"
      />
    </>
  )
}
