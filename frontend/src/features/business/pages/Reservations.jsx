import { useMemo, useState } from 'react'
import {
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
import { addDays, formatDate, formatTime, fullName, parseDate, toISODate, today } from '../../../utils/format'
import { useI18n } from '../../../i18n/I18nProvider'

const useText = () => {
  const { t } = useI18n()
  return { t, k: (key, vars) => t(`business.reservations.${key}`, vars) }
}

const OPEN_HOUR = 11
const CLOSE_HOUR = 24

function guestName(db, r) {
  return r.guest_name || fullName(db.users.find((u) => u.id === r.customer_id))
}

function ReservationForm({ open, onClose, rid, tables, date }) {
  const { actions } = useData()
  const { t, k } = useText()
  const toast = useToast()
  const form = useForm(
    { guest_name: '', guest_phone: '', reservation_date: date, start_time: '19:00', end_time: '21:00', party_size: 2, table_id: '', notes: '' },
    schema({
      guest_name: rules.required(k('f.guestName')),
      reservation_date: rules.required(k('f.date')),
      start_time: rules.required(k('f.startTime')),
      end_time: [rules.required(k('f.endTime')), (v, all) => (v <= all.start_time ? k('endAfterStart') : '')],
      party_size: (v) => (Number(v) < 1 ? k('atLeastOne') : ''),
      table_id: rules.required(k('f.table')),
    }),
  )
  const fitting = tables.filter((x) => x.status !== 'inactive' && x.capacity >= Number(form.values.party_size || 1))
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.createReservation(rid, { ...values, party_size: Number(values.party_size), table_id: Number(values.table_id) }), {
      toast,
      setErrors: form.setErrors,
      success: [k('created'), k('createdBody', { name: values.guest_name, date: formatDate(values.reservation_date), time: formatTime(values.start_time) })],
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      width={600}
      title={k('new')}
      description={k('newDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="reservation-form">
            {k('create')}
          </Button>
        </>
      }
    >
      <form id="reservation-form" className="form-grid form-grid--2" onSubmit={submit} noValidate>
        <Field label={k('f.guestName')} required error={form.errors.guest_name}>
          <Input {...form.bind('guest_name')} autoComplete="off" data-autofocus />
        </Field>
        <Field label={t('auth.fields.phone')} hint={k('phoneHint')}>
          <Input type="tel" {...form.bind('guest_phone')} />
        </Field>
        <Field label={k('f.date')} required error={form.errors.reservation_date}>
          <Input type="date" min={today()} {...form.bind('reservation_date')} />
        </Field>
        <Field label={k('f.partySize')} required error={form.errors.party_size}>
          <Input type="number" min="1" max="30" {...form.bind('party_size')} />
        </Field>
        <Field label={k('f.start')} required error={form.errors.start_time}>
          <Input type="time" {...form.bind('start_time')} />
        </Field>
        <Field label={k('f.end')} required error={form.errors.end_time}>
          <Input type="time" {...form.bind('end_time')} />
        </Field>
        <Field label={k('f.table')} required error={form.errors.table_id} className="span-2" hint={k('fitting', { count: fitting.length })}>
          <Select {...form.bind('table_id')}>
            <option value="">{k('chooseTable')}</option>
            {fitting.map((x) => (
              <option key={x.id} value={x.id}>
                {k('tableSeats', { number: x.table_number, count: x.capacity })}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={k('f.notes')} className="span-2" hint={k('notesHint')}>
          <Textarea rows={2} {...form.bind('notes')} />
        </Field>
      </form>
    </Modal>
  )
}

function Timeline({ reservations, tables, onSelect, isToday, db }) {
  const { t } = useI18n()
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
        {tables.map((table) => (
          <div key={table.id} className="timeline__row">
            <span className="timeline__label">
              {t('business.reservations.tableShort', { number: table.table_number })} <span className="text-subtle">· {table.capacity}</span>
            </span>
            <div className="timeline__track">
              {reservations
                .filter((r) => r.table_id === table.id)
                .map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`timeline__block timeline__block--${r.status}`}
                    style={{ left: `${pos(r.start_time)}%`, width: `${pos(r.end_time) - pos(r.start_time)}%` }}
                    onClick={() => onSelect(r.id)}
                    title={`${guestName(db, r)} · ${t('business.guests', { count: r.party_size })}`}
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
  const { db, version, actions } = useData()
  const { t, k } = useText()
  const { rid, allowed } = useWorkspace()
  const canManage = allowed('manageReservations')
  const toast = useToast()
  const [date, setDate] = useState(today())
  const [view, setView] = useState('timeline')
  const [statusFilter, setStatusFilter] = useState('active')
  const [selectedId, setSelectedId] = useState(null)
  const [creating, setCreating] = useState(false)
  const [cancelling, setCancelling] = useState(null)

  const { tables, all } = useMemo(
    () => ({
      tables: db.tables.filter((x) => x.restaurant_id === rid && x.status !== 'inactive').sort((a, b) => a.table_number - b.table_number),
      all: db.reservations.filter((r) => r.restaurant_id === rid),
    }),
    [db, version, rid], // eslint-disable-line react-hooks/exhaustive-deps
  )

  const days = Array.from({ length: 14 }, (_, i) => toISODate(addDays(parseDate(today()), i - 3)))
  const dayRows = all.filter((r) => r.reservation_date === date).sort((a, b) => a.start_time.localeCompare(b.start_time))
  const visible = dayRows.filter((r) => (statusFilter === 'active' ? ['pending', 'confirmed'].includes(r.status) : statusFilter === 'all' || r.status === statusFilter))
  const selected = all.find((r) => r.id === selectedId)
  const guests = dayRows.filter((r) => r.status !== 'cancelled').reduce((s, r) => s + r.party_size, 0)

  const setStatus = (r, status, message) => attempt(() => actions.updateReservation(r.id, { status }), { toast, success: message })

  return (
    <>
      <PageHeader
        title={t('business.nav.reservations')}
        description={k('description')}
        actions={<Button icon="plus" onClick={() => setCreating(true)}>{k('new')}</Button>}
      />

      <div className="date-strip" role="group" aria-label={k('chooseDay')} style={{ marginBottom: 20 }}>
        {days.map((d) => {
          const count = all.filter((r) => r.reservation_date === d && r.status !== 'cancelled').length
          return (
            <button key={d} type="button" className="date-pill" aria-pressed={d === date} onClick={() => setDate(d)}>
              {d === today() ? t('business.overview.today') : formatDate(d, { weekday: 'short' })}
              <strong>{parseDate(d).getDate()}</strong>
              <span className="date-pill__count">{k('booked', { count })}</span>
            </button>
          )
        })}
      </div>

      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('bookings')} icon="calendar" value={dayRows.filter((r) => r.status !== 'cancelled').length} hint={formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })} />
        <StatCard label={k('guestsExpected')} icon="users" value={guests} hint={t('business.orders.excludingCancellations')} />
        <StatCard label={k('awaiting')} icon="clock" value={dayRows.filter((r) => r.status === 'pending').length} hint={k('awaitingHint')} />
        <StatCard label={t('status.cancelled')} icon="ban" value={dayRows.filter((r) => r.status === 'cancelled').length} hint={k('onThisDay')} />
      </div>

      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label={k('col.status')}
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'active', label: k('upcoming') },
              ...['pending', 'confirmed', 'completed', 'cancelled'].map((s) => ({ value: s, label: t(`status.${s}`) })),
              { value: 'all', label: t('ui.all') },
            ]}
          />
          <span className="spacer" />
          <SegmentedControl
            label={t('business.orders.view')}
            value={view}
            onChange={setView}
            options={[
              { value: 'timeline', label: k('timeline') },
              { value: 'list', label: t('business.orders.list') },
            ]}
          />
        </div>
        {visible.length === 0 ? (
          <EmptyState icon="calendar" title={k('none')} body={k('noneBody')} action={<Button variant="secondary" icon="plus" onClick={() => setCreating(true)}>{k('new')}</Button>} />
        ) : view === 'timeline' ? (
          <Timeline reservations={visible} tables={tables} onSelect={setSelectedId} isToday={date === today()} db={db} />
        ) : (
          <DataTable
            caption={t('business.nav.reservations')}
            rows={visible}
            onRowClick={(r) => setSelectedId(r.id)}
            columns={[
              { key: 'time', header: k('col.time'), render: (r) => `${formatTime(r.start_time)} – ${formatTime(r.end_time)}` },
              { key: 'guest', header: k('col.guest'), primary: true, render: (r) => <span className="strong">{guestName(db, r)}</span> },
              { key: 'party_size', header: k('col.party'), align: 'right' },
              { key: 'table_number', header: k('f.table'), render: (r) => t('business.tableNumber', { number: r.table_number }) },
              { key: 'status', header: k('col.status'), render: (r) => <StatusBadge status={r.status} /> },
              { key: 'notes', header: k('f.notes'), mobile: false, render: (r) => <span className="text-muted truncate" style={{ maxWidth: 220, display: 'inline-block' }}>{r.notes || '—'}</span> },
            ]}
          />
        )}
      </Card>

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
                  {k('cancelBooking')}
                </Button>
              )}
              {canManage && selected.status === 'pending' && (
                <Button icon="check" onClick={() => setStatus(selected, 'confirmed', k('confirmed'))}>
                  {t('ui.confirm')}
                </Button>
              )}
              {canManage && selected.status === 'confirmed' && (
                <Button icon="checkCircle" onClick={() => setStatus(selected, 'completed', k('completed'))}>
                  {k('markCompleted')}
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
                [k('f.partySize'), t('business.guests', { count: selected.party_size })],
                [k('f.table'), t('business.tableNumber', { number: selected.table_number })],
                [k('col.time'), `${formatTime(selected.start_time)} – ${formatTime(selected.end_time)}`],
                [t('auth.fields.phone'), selected.guest_phone || '—'],
                [k('reference'), `RES-${selected.id}`],
                [k('bookedOn'), formatDate(selected.created_at)],
              ]}
            />
            <div>
              <p className="field__label" style={{ marginBottom: 6 }}>{k('f.notes')}</p>
              <p className="text-sm text-muted">{selected.notes || k('noNotes')}</p>
            </div>
            {!canManage && ['pending', 'confirmed'].includes(selected.status) && (
              <p className="text-sm text-muted">{k('staffNote')}</p>
            )}
            {canManage && ['pending', 'confirmed'].includes(selected.status) && (
              <Field label={k('moveTable')}>
                <Select
                  value={selected.table_id}
                  onChange={(e) =>
                    attempt(() => actions.updateReservation(selected.id, { table_id: Number(e.target.value) }), { toast, success: k('tableChanged') })
                  }
                >
                  {tables
                    .filter((x) => x.capacity >= selected.party_size)
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {k('tableSeats', { number: x.table_number, count: x.capacity })}
                      </option>
                    ))}
                </Select>
              </Field>
            )}
          </div>
        )}
      </Drawer>

      {creating && <ReservationForm open onClose={() => setCreating(false)} rid={rid} tables={tables} date={date < today() ? today() : date} />}
      <ConfirmDialog
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        onConfirm={() => {
          setStatus(cancelling, 'cancelled', k('cancelled'))
          setCancelling(null)
        }}
        title={k('cancelTitle')}
        body={cancelling && k('cancelBody', { name: guestName(db, cancelling), count: cancelling.party_size })}
        confirmLabel={k('cancelConfirm')}
      />
    </>
  )
}
