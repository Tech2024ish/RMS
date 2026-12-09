import { useState } from 'react'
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
  QueryState,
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
import { useGateway, useOrders, useReservations, useTables } from '../../../data/gateway'
import { ACTIVE_ORDER_STATUSES, reservationName } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatMoney, formatTime, today } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'

const STATUSES = [
  { value: 'available', label: 'Available' },
  { value: 'occupied', label: 'Occupied' },
  { value: 'reserved', label: 'Reserved' },
  { value: 'inactive', label: 'Inactive' },
]

function TableForm({ open, onClose, onSaved, table, rid, nextNumber }) {
  const gateway = useGateway()
  const toast = useToast()
  const form = useForm(
    { table_number: table?.table_number ?? nextNumber, capacity: table?.capacity ?? 4, status: table?.status ?? 'available' },
    schema({
      table_number: [rules.required('Table number'), (v) => (Number(v) < 1 ? 'Use a number from 1.' : '')],
      capacity: [rules.required('Capacity'), (v) => (Number(v) < 1 || Number(v) > 30 ? 'Seats must be between 1 and 30.' : '')],
    }),
  )
  const [submit, saving] = useSubmit(
    form.handleSubmit(async (v) => {
      const values = { ...v, table_number: Number(v.table_number), capacity: Number(v.capacity) }
      const ok = await attempt(() => (table ? gateway.updateTable(rid, table.id, values) : gateway.createTable(rid, values)), {
        toast,
        setErrors: form.setErrors,
        success: table ? `Table ${values.table_number} updated` : `Table ${values.table_number} added`,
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
      title={table ? `Edit table ${table.table_number}` : 'Add a table'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="table-form" loading={saving}>
            {table ? 'Save changes' : 'Add table'}
          </Button>
        </>
      }
    >
      <form id="table-form" className="form-grid form-grid--2" onSubmit={submit} noValidate>
        <Field label="Table number" required error={form.errors.table_number}>
          <Input type="number" min="1" {...form.bind('table_number')} data-autofocus />
        </Field>
        <Field label="Seats" required error={form.errors.capacity} hint="Maximum party size for this table.">
          <Input type="number" min="1" max="30" {...form.bind('capacity')} />
        </Field>
        <Field label="Status" className="span-2">
          <Select {...form.bind('status')} options={STATUSES} />
        </Field>
      </form>
    </Modal>
  )
}

export default function Tables() {
  const { db } = useData()
  const gateway = useGateway()
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const [view, setView] = useState('floor')
  const [filter, setFilter] = useState('all')
  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const manage = allowed('manageTables')

  const tablesQuery = useTables(rid)
  const tables = tablesQuery.data ?? []
  // One request for today's bookings across the floor (the API filters by a single date).
  const todayQuery = useReservations(rid, { date: today() })
  const bookedToday = (todayQuery.data ?? []).filter((r) => r.status !== 'cancelled')
  const counts = Object.fromEntries(STATUSES.map((s) => [s.value, tables.filter((t) => t.status === s.value).length]))
  const visible = filter === 'all' ? tables : tables.filter((t) => t.status === filter)
  const seats = tables.filter((t) => t.status !== 'inactive').reduce((s, t) => s + t.capacity, 0)
  const table = selected && tables.find((t) => t.id === selected)

  const bookings = table ? bookedToday.filter((r) => r.table_id === table.id).sort((a, b) => a.start_time.localeCompare(b.start_time)) : []
  // The API filters orders by one status at a time, so active ones are picked out here.
  const tableOrders = useOrders(rid, { table: table?.id }, { enabled: Boolean(table) })
  const openOrders = (tableOrders.data ?? []).filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status))

  const setStatus = async (status) => {
    if (await attempt(() => gateway.updateTable(rid, table.id, { status }), { toast, success: `Table ${table.table_number} is now ${status}` })) tablesQuery.reload()
  }

  return (
    <>
      <PageHeader
        title="Tables"
        description="Your floor at a glance. Tap a table to seat guests, clear it or see today’s bookings."
        actions={manage && <Button icon="plus" onClick={() => setForm({})}>Add table</Button>}
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Available" icon="checkCircle" value={counts.available} hint="Ready to seat" />
        <StatCard label="Occupied" icon="users" value={counts.occupied} hint="Guests seated" />
        <StatCard label="Reserved" icon="calendar" value={counts.reserved} hint="Held for bookings" />
        <StatCard label="Total seats" icon="table" value={seats} hint={`${tables.length} tables, ${counts.inactive} inactive`} />
      </div>

      <QueryState query={tablesQuery} label="tables">
      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label="Filter by status"
            value={filter}
            onChange={setFilter}
            options={[{ value: 'all', label: 'All', count: tables.length }, ...STATUSES.map((s) => ({ ...s, count: counts[s.value] }))]}
          />
          <span className="spacer" />
          <SegmentedControl
            label="View"
            value={view}
            onChange={setView}
            options={[
              { value: 'floor', label: 'Floor plan' },
              { value: 'list', label: 'List' },
            ]}
          />
        </div>
        {view === 'floor' ? (
          <div style={{ padding: 16 }}>
            <div className="legend" style={{ marginBottom: 12 }}>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-success)' }} />Available</span>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-primary)', background: 'var(--color-primary-soft)' }} />Occupied</span>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-info)', background: 'var(--color-info-soft)' }} />Reserved</span>
              <span><span className="legend__swatch" style={{ borderColor: 'var(--color-line-strong)', borderStyle: 'dashed' }} />Inactive</span>
            </div>
            <div className="floor">
              {visible.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={cx('floor-table', `floor-table--${t.status}`, t.capacity <= 2 && 'floor-table--round', t.capacity >= 8 && 'floor-table--large')}
                  onClick={() => setSelected(t.id)}
                  aria-label={`Table ${t.table_number}, ${t.capacity} seats, ${t.status}`}
                >
                  <span className="floor-table__number">{t.table_number}</span>
                  <span className="floor-table__seats">{t.capacity} seats</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-subtle" style={{ marginTop: 10 }}>
              Floor layout is arranged by table number. Drag-and-drop positioning is planned once table coordinates are stored by the API.
            </p>
          </div>
        ) : (
          <DataTable
            caption="Tables"
            rows={visible}
            onRowClick={(t) => setSelected(t.id)}
            columns={[
              { key: 'table_number', header: 'Table', primary: true, render: (t) => <span className="strong">Table {t.table_number}</span> },
              { key: 'capacity', header: 'Seats', align: 'right' },
              { key: 'status', header: 'Status', render: (t) => <StatusBadge status={t.status} /> },
              {
                key: 'today',
                header: 'Bookings today',
                align: 'right',
                render: (t) => (todayQuery.data ? bookedToday.filter((r) => r.table_id === t.id).length : '—'),
              },
            ]}
          />
        )}
      </Card>
      </QueryState>

      <Drawer
        open={Boolean(table)}
        onClose={() => setSelected(null)}
        title={table ? `Table ${table.table_number}` : ''}
        description={table ? `${table.capacity} seats` : ''}
        footer={
          table &&
          manage && (
            <>
              <Button variant="ghost" icon="trash" onClick={() => setDeleting(table)} style={{ marginRight: 'auto', color: 'var(--color-danger)' }}>
                Delete
              </Button>
              <Button variant="secondary" icon="edit" onClick={() => setForm({ table })}>
                Edit
              </Button>
            </>
          )
        }
      >
        {table && (
          <div className="stack" style={{ '--gap': '24px' }}>
            <div>
              <p className="field__label" style={{ marginBottom: 8 }}>Status</p>
              {manage ? (
                <SegmentedControl label="Table status" value={table.status} onChange={setStatus} options={STATUSES} />
              ) : (
                <StatusBadge status={table.status} />
              )}
            </div>
            <DetailList
              items={[
                ['Current status', <StatusBadge key="s" status={table.status} />],
                ['Open orders', tableOrders.data ? openOrders.length : '—'],
                ['Open balance', tableOrders.data ? formatMoney(openOrders.reduce((s, o) => s + Number(o.total), 0)) : '—'],
              ]}
            />
            <div>
              <h3 className="card__title" style={{ marginBottom: 8 }}>Today’s bookings</h3>
              {bookings.length ? (
                bookings.map((r) => (
                  <div key={r.id} className="list-row">
                    <span className="time-chip">{formatTime(r.start_time)}</span>
                    <div className="spacer">
                      <p className="list-row__title">{reservationName(db, r)}</p>
                      <p className="list-row__meta">{r.party_size} guests until {formatTime(r.end_time)}</p>
                    </div>
                    <StatusBadge status={r.status} />
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted">{todayQuery.error ? todayQuery.error.message : todayQuery.data ? 'No bookings today.' : 'Loading bookings…'}</p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {form && (
        <TableForm open onClose={() => setForm(null)} onSaved={tablesQuery.reload} table={form.table} rid={rid} nextNumber={Math.max(0, ...tables.map((t) => t.table_number)) + 1} />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          const target = deleting
          setDeleting(null)
          // The API refuses (400) to delete a table any reservation refers to; the toast says so.
          if (await attempt(() => gateway.deleteTable(rid, target.id), { toast, success: `Table ${target.table_number} deleted` })) {
            setSelected(null)
            tablesQuery.reload()
          }
        }}
        title={`Delete table ${deleting?.table_number}?`}
        body="Existing reservations keep their history. To take a table out of service temporarily, set it to Inactive instead."
        confirmLabel="Delete table"
      />
    </>
  )
}
