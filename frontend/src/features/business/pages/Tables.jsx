import { useMemo, useState } from 'react'
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  Drawer,
  Field,
  Input,
  Modal,
  PageHeader,
  SegmentedControl,
  Select,
  StatCard,
  StatusBadge,
  rules,
  schema,
  useForm,
  useToast,
} from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { cx } from '../../../utils/cx'
import { formatMoney, formatTime, fullName, today } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { statusLabel } from '../../../components/ui'

const STATUS_VALUES = ['available', 'occupied', 'reserved', 'inactive']
const statusOptions = () => STATUS_VALUES.map((value) => ({ value, label: statusLabel(value) }))

function TableForm({ open, onClose, table, rid, nextNumber }) {
  const { actions } = useData()
  const { t, k } = useT('business.tables')
  const toast = useToast()
  const form = useForm(
    { table_number: table?.table_number ?? nextNumber, capacity: table?.capacity ?? 4, status: table?.status ?? 'available' },
    schema({
      table_number: [rules.required(k('f.number')), (v) => (Number(v) < 1 ? k('numberMin') : '')],
      capacity: [rules.required(k('f.seats')), (v) => (Number(v) < 1 || Number(v) > 30 ? k('seatsRange') : '')],
    }),
  )
  const submit = form.handleSubmit(async (v) => {
    const values = { ...v, table_number: Number(v.table_number), capacity: Number(v.capacity) }
    const ok = await attempt(() => (table ? actions.updateTable(table.id, values) : actions.createTable(rid, values)), {
      toast,
      setErrors: form.setErrors,
      success: table ? k('updated', { number: values.table_number }) : k('added', { number: values.table_number }),
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={table ? k('editTitle', { number: table.table_number }) : k('addTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="table-form">
            {table ? t('ui.saveChanges') : k('add')}
          </Button>
        </>
      }
    >
      <form id="table-form" className="form-grid form-grid--2" onSubmit={submit} noValidate>
        <Field label={k('f.number')} required error={form.errors.table_number}>
          <Input type="number" min="1" {...form.bind('table_number')} data-autofocus />
        </Field>
        <Field label={k('f.seats')} required error={form.errors.capacity} hint={k('seatsHint')}>
          <Input type="number" min="1" max="30" {...form.bind('capacity')} />
        </Field>
        <Field label={k('f.status')} className="span-2">
          <Select {...form.bind('status')} options={statusOptions()} />
        </Field>
      </form>
    </Modal>
  )
}

export default function Tables() {
  const { db, version, actions } = useData()
  const { t, k } = useT('business.tables')
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const [view, setView] = useState('floor')
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const manage = allowed('manageTables')

  const tables = useMemo(() => db.tables.filter((x) => x.restaurant_id === rid).sort((a, b) => a.table_number - b.table_number), [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const counts = Object.fromEntries(STATUS_VALUES.map((s) => [s, tables.filter((x) => x.status === s).length]))
  const visible = filter === 'all' ? tables : tables.filter((x) => x.status === filter)
  const seats = tables.filter((x) => x.status !== 'inactive').reduce((s, x) => s + x.capacity, 0)
  const table = selected && tables.find((x) => x.id === selected)

  const bookings = table
    ? db.reservations.filter((r) => r.table_id === table.id && r.reservation_date === today() && r.status !== 'cancelled').sort((a, b) => a.start_time.localeCompare(b.start_time))
    : []
  const openOrders = table ? db.orders.filter((o) => o.table_id === table.id && ['pending', 'confirmed', 'preparing', 'ready', 'served'].includes(o.status)) : []

  const setStatus = (status) =>
    attempt(() => actions.updateTable(table.id, { status }), { toast, success: k('nowStatus', { number: table.table_number, status: statusLabel(status) }) })

  return (
    <>
      <PageHeader
        title={t('business.nav.tables')}
        description={k('description')}
        actions={manage && <Button icon="plus" onClick={() => setForm({})}>{k('add')}</Button>}
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={statusLabel('available')} icon="checkCircle" value={counts.available} hint={k('readyToSeat')} />
        <StatCard label={statusLabel('occupied')} icon="users" value={counts.occupied} hint={k('guestsSeated')} />
        <StatCard label={statusLabel('reserved')} icon="calendar" value={counts.reserved} hint={k('heldForBookings')} />
        <StatCard label={k('totalSeats')} icon="table" value={seats} hint={k('totalHint', { count: tables.length, inactive: counts.inactive })} />
      </div>

      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label={k('filterStatus')}
            value={filter}
            onChange={setFilter}
            options={[{ value: 'all', label: t('ui.all'), count: tables.length }, ...statusOptions().map((s) => ({ ...s, count: counts[s.value] }))]}
          />
          <span className="spacer" />
          <SegmentedControl
            label={t('business.orders.view')}
            value={view}
            onChange={setView}
            options={[
              { value: 'floor', label: k('floorPlan') },
              { value: 'list', label: t('business.orders.list') },
            ]}
          />
        </div>
        {view === 'floor' ? (
          <div style={{ padding: 16 }}>
            <div className="legend" style={{ marginBottom: 12 }}>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-success)' }} />{statusLabel('available')}</span>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-primary)', background: 'var(--color-primary-soft)' }} />{statusLabel('occupied')}</span>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-info)', background: 'var(--color-info-soft)' }} />{statusLabel('reserved')}</span>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-line-strong)', borderStyle: 'dashed' }} />{statusLabel('inactive')}</span>
            </div>
            <div className="floor">
              {visible.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  className={cx('floor-table', `floor-table--${x.status}`, x.capacity <= 2 && 'floor-table--round', x.capacity >= 8 && 'floor-table--large')}
                  onClick={() => setSelected(x.id)}
                  aria-label={k('tableAria', { number: x.table_number, count: x.capacity, status: statusLabel(x.status) })}
                >
                  <span className="floor-table__number">{x.table_number}</span>
                  <span className="floor-table__seats">{k('seats', { count: x.capacity })}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-subtle" style={{ marginTop: 10 }}>
              {k('floorNote')}
            </p>
          </div>
        ) : (
          <DataTable
            caption={t('business.nav.tables')}
            rows={visible}
            onRowClick={(x) => setSelected(x.id)}
            columns={[
              { key: 'table_number', header: k('col.table'), primary: true, render: (x) => <span className="strong">{t('business.tableNumber', { number: x.table_number })}</span> },
              { key: 'capacity', header: k('f.seats'), align: 'right' },
              { key: 'status', header: k('f.status'), render: (x) => <StatusBadge status={x.status} /> },
              {
                key: 'today',
                header: k('col.bookingsToday'),
                align: 'right',
                render: (x) => db.reservations.filter((r) => r.table_id === x.id && r.reservation_date === today() && r.status !== 'cancelled').length,
              },
            ]}
          />
        )}
      </Card>

      <Drawer
        open={Boolean(table)}
        onClose={() => setSelected(null)}
        title={table ? t('business.tableNumber', { number: table.table_number }) : ''}
        description={table ? k('seats', { count: table.capacity }) : ''}
        footer={
          table &&
          manage && (
            <>
              <Button variant="ghost" icon="trash" onClick={() => setDeleting(table)} style={{ marginRight: 'auto', color: 'var(--color-danger)' }}>
                {t('ui.delete')}
              </Button>
              <Button variant="secondary" icon="edit" onClick={() => setForm({ table })}>
                {t('ui.edit')}
              </Button>
            </>
          )
        }
      >
        {table && (
          <div className="stack" style={{ '--gap': '24px' }}>
            <div>
              <p className="field__label" style={{ marginBottom: 8 }}>{k('f.status')}</p>
              {manage ? (
                <SegmentedControl label={k('tableStatus')} value={table.status} onChange={setStatus} options={statusOptions()} />
              ) : (
                <StatusBadge status={table.status} />
              )}
            </div>
            <DetailList
              items={[
                [k('currentStatus'), <StatusBadge key="s" status={table.status} />],
                [k('openOrders'), openOrders.length],
                [k('openBalance'), formatMoney(openOrders.reduce((s, o) => s + Number(o.total), 0))],
              ]}
            />
            <div>
              <h3 className="card__title" style={{ marginBottom: 8 }}>{k('todaysBookings')}</h3>
              {bookings.length ? (
                bookings.map((r) => (
                  <div key={r.id} className="list-row">
                    <span className="time-chip">{formatTime(r.start_time)}</span>
                    <div className="spacer">
                      <p className="list-row__title">{r.guest_name || fullName(db.users.find((u) => u.id === r.customer_id))}</p>
                      <p className="list-row__meta">{k('guestsUntil', { count: r.party_size, time: formatTime(r.end_time) })}</p>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted">{k('noBookings')}</p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {form && (
        <TableForm open onClose={() => setForm(null)} table={form.table} rid={rid} nextNumber={Math.max(0, ...tables.map((x) => x.table_number)) + 1} />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          attempt(() => actions.deleteTable(deleting.id), { toast, success: k('deleted', { number: deleting.table_number }) })
          setDeleting(null)
          setSelected(null)
        }}
        title={k('deleteTitle', { number: deleting?.table_number })}
        body={k('deleteBody')}
        confirmLabel={k('delete')}
      />
    </>
  )
}
