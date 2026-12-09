import { useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  EmptyState,
  Field,
  Input,
  PageHeader,
  QueryState,
  SegmentedControl,
  Select,
  StatCard,
  StatusBadge,
  useToast,
} from '../../../components/ui'
import { BarChart } from '../../../components/charts/Charts'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt } from '../../../data/store'
import { useGateway, useInventoryItem, usePeople } from '../../../data/gateway'
import { INVENTORY_UNITS, MOVEMENT_TYPES } from '../../../data/selectors'
import { addDays, formatDate, formatDateTime, formatNumber, formatShortDate, humanize, toISODate, toNumber } from '../../../utils/format'
import { StockMovementModal } from '../components/StockMovementModal'
import { DAY_MS, useNow } from '../../../utils/useNow'

export default function InventoryItemPage() {
  const { itemId } = useParams()
  const { rid } = useWorkspace()
  const query = useInventoryItem(rid, Number(itemId))
  return (
    <QueryState query={query} label="this item">
      {query.data?.item ? (
        <ItemView item={query.data.item} movements={query.data.movements} onChanged={query.reload} />
      ) : (
        <EmptyState icon="package" title="Item not found" action={<ButtonLink to="/app/inventory" variant="secondary">Back to inventory</ButtonLink>} />
      )}
    </QueryState>
  )
}

function ItemView({ item, movements, onChanged }) {
  const gateway = useGateway()
  const { rid, allowed } = useWorkspace()
  const people = usePeople(rid, { enabled: allowed('viewMembers') })
  const toast = useToast()
  const [moving, setMoving] = useState(null)
  const [archiving, setArchiving] = useState(false)
  const [type, setType] = useState('all')
  const [name, setName] = useState(null)
  const now = useNow()

  const save = async (fields, success) => {
    const ok = await attempt(() => gateway.saveInventoryItem(rid, fields, item.id), { toast, success })
    if (ok) onChanged()
    return ok
  }
  const visible = type === 'all' ? movements : movements.filter((m) => m.movement_type === type)
  const used30 = movements.filter((m) => m.movement_type === 'issue' && now - new Date(m.created_at) < 30 * DAY_MS).reduce((s, m) => s - toNumber(m.quantity_delta), 0)
  const wasted30 = movements.filter((m) => m.movement_type === 'waste' && now - new Date(m.created_at) < 30 * DAY_MS).reduce((s, m) => s - toNumber(m.quantity_delta), 0)
  const daily = used30 / 30
  const daysLeft = daily > 0 ? Math.floor(item.balance / daily) : null
  const manager = allowed('manageInventory')

  const usage = Array.from({ length: 14 }, (_, i) => {
    const day = toISODate(addDays(new Date(), i - 13))
    return {
      label: formatShortDate(day),
      value: movements.filter((m) => m.created_at.slice(0, 10) === day && toNumber(m.quantity_delta) < 0).reduce((s, m) => s - toNumber(m.quantity_delta), 0),
    }
  })

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Inventory', to: '/app/inventory' }, { label: item.name }]}
        title={item.name}
        description={`Measured in ${INVENTORY_UNITS.find((u) => u.value === item.unit)?.label.toLowerCase()}`}
        actions={
          item.is_active &&
          manager && (
            <>
              <Button variant="secondary" onClick={() => setMoving('waste')}>
                Record waste
              </Button>
              <Button icon="plus" onClick={() => setMoving('receipt')}>
                Receive stock
              </Button>
            </>
          )
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="On hand" icon="package" value={`${formatNumber(item.balance, 2)} ${item.unit}`} hint={<StatusBadge status={item.status} />} />
        <StatCard label="Used · 30 days" icon="utensils" value={`${formatNumber(used30, 2)} ${item.unit}`} hint={`≈ ${formatNumber(daily, 2)} ${item.unit} a day`} />
        <StatCard label="Wasted · 30 days" icon="trash" value={`${formatNumber(wasted30, 2)} ${item.unit}`} hint={used30 ? `${formatNumber((wasted30 / (used30 + wasted30)) * 100, 1)}% of outflow` : 'No usage yet'} />
        <StatCard label="Days of cover" icon="clock" value={daysLeft === null ? '—' : daysLeft} hint="At the current usage rate" />
      </div>

      <div className="dash-grid">
        <div className="stack">
          <Card title="Daily outflow" subtitle="Issues and waste, last 14 days">
            <BarChart data={usage} formatValue={(v) => `${formatNumber(v, 1)}`} color="var(--chart-3)" />
          </Card>
          <Card flush title="Stock movements" subtitle="Every change to this item’s balance, newest first">
            <div className="toolbar">
              <SegmentedControl label="Movement type" value={type} onChange={setType} options={[{ value: 'all', label: 'All' }, ...MOVEMENT_TYPES]} />
            </div>
            <DataTable
              caption="Stock movements"
              rows={visible}
              empty={<EmptyState icon="refresh" title="No movements yet" body="Receive stock to set the opening balance." />}
              columns={[
                { key: 'created_at', header: 'When', primary: true, render: (m) => formatDateTime(m.created_at) },
                { key: 'type', header: 'Type', render: (m) => humanize(m.movement_type) },
                {
                  key: 'delta',
                  header: 'Change',
                  align: 'right',
                  render: (m) => (
                    <span className="tabular strong" style={{ color: toNumber(m.quantity_delta) >= 0 ? 'var(--color-success)' : 'var(--color-danger)' }}>
                      {toNumber(m.quantity_delta) >= 0 ? '+' : ''}
                      {formatNumber(m.quantity_delta, 3)}
                    </span>
                  ),
                },
                { key: 'reference', header: 'Reference', render: (m) => <span className="mono">{m.reference || '—'}</span> },
                { key: 'notes', header: 'Notes', mobile: false, render: (m) => <span className="text-muted">{m.notes || '—'}</span> },
                { key: 'by', header: 'By', mobile: false, render: (m) => people(m.recorded_by_id) },
              ]}
            />
          </Card>
        </div>
        <div className="stack">
          <Card title="Details">
            <DetailList
              items={[
                ['Status', <StatusBadge key="s" status={item.status} />],
                ['Unit', item.unit],
                ['Movements', movements.length],
                ['Created', formatDate(item.created_at)],
              ]}
            />
          </Card>
          {manager && (
            <Card title="Settings">
              <div className="stack">
                <Field label="Name" error={name && name.length > 150 ? 'Use 150 characters or fewer.' : undefined}>
                  <Input value={name ?? item.name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Unit" hint={movements.length ? 'Locked: stock has already been recorded in this unit.' : undefined}>
                  <Select value={item.unit} disabled={movements.length > 0} options={INVENTORY_UNITS} onChange={(e) => save({ unit: e.target.value, name: item.name }, 'Unit updated')} />
                </Field>
                <div className="row row--between">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!name?.trim() || name === item.name || name.length > 150}
                    onClick={async () => (await save({ name }, 'Item renamed')) && setName(null)}
                  >
                    Save name
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => (item.is_active ? setArchiving(true) : save({ name: item.name, is_active: true }, 'Item restored'))}>
                    {item.is_active ? 'Archive item' : 'Restore item'}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      {moving && <StockMovementModal open onClose={() => setMoving(null)} onRecorded={onChanged} item={item} initialType={moving} />}
      <ConfirmDialog
        open={archiving}
        tone="warning"
        onClose={() => setArchiving(false)}
        onConfirm={() => {
          setArchiving(false)
          save({ name: item.name, is_active: false }, `${item.name} archived`)
        }}
        title={`Archive ${item.name}?`}
        body="Archived items are hidden from stock counts and alerts. Their movement history is kept and you can restore them later."
        confirmLabel="Archive"
      />
    </>
  )
}
