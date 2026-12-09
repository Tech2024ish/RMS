import { useState } from 'react'
import { Button, EmptyState, Field, Icon, Modal, SearchInput, Select, Skeleton, Textarea, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt } from '../../../data/store'
import { useGateway, useMenu, useTables } from '../../../data/gateway'
import { formatMoney } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'

/** Point-of-sale style order entry for staff. */
export function NewOrderModal({ open, onClose, rid, onCreated }) {
  const gateway = useGateway()
  const { allowed } = useWorkspace()
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [lines, setLines] = useState({})
  const [tableId, setTableId] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  // Owners read the full menu; everyone else the public menu (already active and available only).
  const menu = useMenu(rid, { manage: allowed('manageMenu') })
  const tablesQuery = useTables(rid)
  const categories = (menu.data?.categories ?? []).filter((c) => c.is_active)
  const activeIds = new Set(categories.map((c) => c.id))
  const items = (menu.data?.items ?? []).filter((i) => i.is_available && activeIds.has(i.category))
  const tables = (tablesQuery.data ?? []).filter((t) => t.status !== 'inactive')
  const visible = items.filter((i) => (category === 'all' || i.category === Number(category)) && i.name.toLowerCase().includes(query.toLowerCase()))
  const chosen = items.filter((i) => lines[i.id])
  const total = chosen.reduce((s, i) => s + Number(i.price) * lines[i.id], 0)

  const setQty = (id, qty) => setLines((l) => ({ ...l, [id]: Math.max(0, qty) }))

  const [submit, saving] = useSubmit(async () => {
    if (!chosen.length) return setError('Add at least one dish.')
    const order = await attempt(
      () => gateway.createOrder(rid, { table_id: tableId ? Number(tableId) : null, notes, items: chosen.map((i) => ({ menu_item_id: i.id, quantity: lines[i.id] })) }),
      { toast, setErrors: (e) => setError(e.items ?? e.table_id ?? e.notes ?? ''), success: ['Order created', 'It is pending until you confirm it.'] },
    )
    if (order) onCreated?.(order)
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={820}
      title="New order"
      description="Pick dishes, assign a table and send the order to the kitchen."
      footer={
        <>
          <span className="spacer text-sm">
            {chosen.length ? (
              <>
                <span className="text-muted">{chosen.reduce((s, i) => s + lines[i.id], 0)} items · </span>
                <span className="price">{formatMoney(total)}</span>
              </>
            ) : (
              <span className="text-muted">No dishes yet</span>
            )}
          </span>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} icon="check" loading={saving}>
            Create order
          </Button>
        </>
      }
    >
      <div className="dash-grid">
        <div className="stack">
          <div className="row row--wrap">
            <div style={{ flex: '1 1 200px' }}>
              <SearchInput label="Search dishes" value={query} onChange={(e) => setQuery(e.target.value)} data-autofocus />
            </div>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category" style={{ width: 170 }}>
              <option value="all">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="picker">
            {visible.map((i) => (
              <div key={i.id} className="picker__item">
                <div className="spacer" style={{ minWidth: 0 }}>
                  <p className="strong text-sm truncate">{i.name}</p>
                  <p className="text-xs text-subtle">{formatMoney(i.price)}</p>
                </div>
                {lines[i.id] ? (
                  <div className="qty">
                    <button type="button" onClick={() => setQty(i.id, lines[i.id] - 1)} aria-label={`Remove one ${i.name}`}>
                      <Icon name="minus" size={14} />
                    </button>
                    <span aria-live="polite">{lines[i.id]}</span>
                    <button type="button" onClick={() => setQty(i.id, lines[i.id] + 1)} aria-label={`Add one ${i.name}`}>
                      <Icon name="plus" size={14} />
                    </button>
                  </div>
                ) : (
                  <Button size="sm" variant="secondary" icon="plus" onClick={() => { setQty(i.id, 1); setError('') }}>
                    Add
                  </Button>
                )}
              </div>
            ))}
            {menu.data === undefined && !menu.error && <Skeleton height={56} />}
            {menu.error && <EmptyState icon="alert" title="The menu could not be loaded" body={menu.error.message} action={<Button variant="secondary" size="sm" onClick={menu.reload}>Try again</Button>} />}
            {menu.data && !visible.length && <EmptyState icon="search" title="No dishes found" />}
          </div>
        </div>
        <div className="stack">
          <Field label="Table" hint="Leave empty for takeaway or counter orders.">
            <Select value={tableId} onChange={(e) => setTableId(e.target.value)}>
              <option value="">No table</option>
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  Table {t.table_number} ({t.status})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Kitchen notes">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Allergies, timing, modifications" />
          </Field>
          <div className="card" style={{ padding: 16 }}>
            <p className="field__label" style={{ marginBottom: 8 }}>Order summary</p>
            {chosen.length ? (
              <ul className="line-items">
                {chosen.map((i) => (
                  <li key={i.id}>
                    <span>
                      {lines[i.id]}× {i.name}
                    </span>
                    <span className="tabular">{formatMoney(Number(i.price) * lines[i.id])}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Dishes you add appear here.</p>
            )}
            {error && <p className="field__error" role="alert" style={{ marginTop: 8 }}>{error}</p>}
          </div>
        </div>
      </div>
    </Modal>
  )
}
