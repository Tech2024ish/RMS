import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  QueryState,
  SearchInput,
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
import { attempt } from '../../../data/store'
import { useGateway, useInventory } from '../../../data/gateway'
import { INVENTORY_UNITS } from '../../../data/selectors'
import { downloadCsv } from '../../../utils/csv'
import { formatNumber, formatRelative } from '../../../utils/format'
import { DAY_MS, useNow } from '../../../utils/useNow'
import { useSubmit } from '../../../utils/useAsync'
import { StockMovementModal } from '../components/StockMovementModal'

/** Out-of-stock items first, then the lowest share of a full delivery, then by name. */
const byLevel = (a, b) => (a.ratio ?? (a.status === 'out' ? 0 : 1)) - (b.ratio ?? (b.status === 'out' ? 0 : 1)) || a.name.localeCompare(b.name)

function ItemForm({ open, onClose, rid }) {
  const gateway = useGateway()
  const toast = useToast()
  const navigate = useNavigate()
  const form = useForm(
    { name: '', unit: 'kg' },
    schema({ name: [rules.required('Item name'), (v) => (v.length > 150 ? 'Use 150 characters or fewer.' : '')] }),
  )
  const [submit, saving] = useSubmit(
    form.handleSubmit(async (values) => {
      const item = await attempt(() => gateway.saveInventoryItem(rid, values), { toast, setErrors: form.setErrors, success: ['Inventory item created', 'Record a receipt to add opening stock.'] })
      if (item) navigate(`/app/inventory/${item.id}`)
    }),
  )
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New inventory item"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="inventory-form" loading={saving}>
            Create item
          </Button>
        </>
      }
    >
      <form id="inventory-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label="Name" required error={form.errors.name}>
          <Input {...form.bind('name')} placeholder="e.g. Extra virgin olive oil" data-autofocus />
        </Field>
        <Field label="Unit of measure" hint="Cannot be changed once stock has been recorded." error={form.errors.unit}>
          <Select {...form.bind('unit')} options={INVENTORY_UNITS} />
        </Field>
      </form>
    </Modal>
  )
}

export default function Inventory() {
  const { rid, restaurant, allowed } = useWorkspace()
  const navigate = useNavigate()
  const [filter, setFilter] = useState('active')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [adjusting, setAdjusting] = useState(null)
  const now = useNow()

  const inventory = useInventory(rid)
  const items = useMemo(() => (inventory.data?.items ?? []).slice().sort(byLevel), [inventory.data])
  // API: no movement feed and no reorder level, so "low" and movement figures are unavailable (null).
  const movements = inventory.data?.movements ?? null
  const levels = items.some((i) => i.ratio !== null)
  const active = items.filter((i) => i.is_active)
  const low = active.filter((i) => i.status === 'low')
  const out = active.filter((i) => i.status === 'out')
  const visible = items.filter(
    (i) =>
      (filter === 'active' ? i.is_active : filter === 'alerts' ? ['low', 'out'].includes(i.status) : filter === 'archived' ? !i.is_active : true) &&
      i.name.toLowerCase().includes(query.toLowerCase()),
  )
  const lastMovement = (id) => movements?.filter((m) => m.item_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  const movementsThisWeek = movements ? movements.filter((m) => now - new Date(m.created_at) < 7 * DAY_MS).length : '—'

  return (
    <>
      <PageHeader
        title="Inventory"
        description="Stock on hand, worked out from every receipt, issue, waste and adjustment."
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={() => downloadCsv(items.map((i) => ({ item: i.name, unit: i.unit, balance: i.balance.toFixed(3), status: i.status })), `${restaurant.name}-stock`)}>
              Export
            </Button>
            {allowed('manageInventory') && <Button icon="plus" onClick={() => setCreating(true)}>New item</Button>}
          </>
        }
      />

      <QueryState query={inventory} label="inventory">
      {(low.length > 0 || out.length > 0) && (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="warning" title={`${low.length + out.length} items need attention`}>
            {[...out, ...low].map((i) => i.name).join(', ')}. Record a delivery or correct the count.
          </Alert>
        </div>
      )}

      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Active items" icon="package" value={active.length} hint={`${items.length - active.length} archived`} />
        <StatCard label="Low stock" icon="alert" value={levels ? low.length : '—'} hint={levels ? 'Below 25% of a full delivery' : 'Shown on each item’s page'} />
        <StatCard label="Out of stock" icon="ban" value={out.length} hint="Zero on hand" />
        <StatCard label="Movements · 7 days" icon="refresh" value={movementsThisWeek} hint={movements ? 'Receipts, issues, waste, adjustments' : 'Shown on each item’s page'} />
      </div>

      <Card flush>
        <div className="toolbar">
          <SearchInput label="Search stock" value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label="Filter"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'active', label: 'Active', count: active.length },
              { value: 'alerts', label: 'Alerts', count: low.length + out.length },
              { value: 'archived', label: 'Archived' },
              { value: 'all', label: 'All' },
            ]}
          />
        </div>
        <DataTable
          caption="Stock levels"
          rows={visible}
          onRowClick={(i) => navigate(`/app/inventory/${i.id}`)}
          columns={[
            { key: 'name', header: 'Item', primary: true, render: (i) => <span className="strong">{i.name}</span> },
            {
              key: 'balance',
              header: 'On hand',
              align: 'right',
              render: (i) => (
                <span className="tabular">
                  {formatNumber(i.balance, 3)} <span className="text-subtle">{i.unit}</span>
                </span>
              ),
            },
            levels && {
              key: 'level',
              header: 'Level',
              mobile: false,
              render: (i) => (
                <div style={{ width: 120 }}>
                  <ProgressBar value={Math.min(1, i.ratio) * 100} label={`${i.name} stock level`} tone={i.status === 'out' ? 'danger' : i.status === 'low' ? 'warning' : 'success'} />
                </div>
              ),
            },
            { key: 'status', header: 'Status', render: (i) => <StatusBadge status={i.status} /> },
            movements && { key: 'last', header: 'Last movement', render: (i) => (lastMovement(i.id) ? formatRelative(lastMovement(i.id).created_at) : 'Never') },
            {
              key: 'actions',
              header: <span className="sr-only">Actions</span>,
              align: 'right',
              mobile: false,
              render: (i) =>
                i.is_active &&
                allowed('manageInventory') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={(e) => {
                      e.stopPropagation()
                      setAdjusting(i)
                    }}
                  >
                    Adjust
                  </Button>
                ),
            },
          ].filter(Boolean)}
        />
      </Card>
      </QueryState>

      {creating && <ItemForm open onClose={() => setCreating(false)} rid={rid} />}
      {adjusting && <StockMovementModal open onClose={() => setAdjusting(null)} onRecorded={inventory.reload} item={adjusting} />}
    </>
  )
}
