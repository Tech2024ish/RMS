import { useMemo, useState } from 'react'
import { Button, EmptyState, Field, Icon, Modal, SearchInput, Select, Textarea, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { menuCategories, menuItems } from '../../../data/selectors'
import { formatMoney } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { statusLabel } from '../../../components/ui'

/** Point-of-sale style order entry for staff. */
export function NewOrderModal({ open, onClose, rid, onCreated }) {
  const { db, actions } = useData()
  const { t, k } = useT('business.newOrder')
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [lines, setLines] = useState({})
  const [tableId, setTableId] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  const { categories, items, tables } = useMemo(
    () => ({
      categories: menuCategories(db, rid).filter((c) => c.is_active),
      items: menuItems(db, rid).filter((i) => i.is_available),
      tables: db.tables.filter((x) => x.restaurant_id === rid && x.status !== 'inactive').sort((a, b) => a.table_number - b.table_number),
    }),
    [db, rid],
  )
  const visible = items.filter((i) => (category === 'all' || i.category === Number(category)) && i.name.toLowerCase().includes(query.toLowerCase()))
  const chosen = items.filter((i) => lines[i.id])
  const total = chosen.reduce((s, i) => s + Number(i.price) * lines[i.id], 0)

  const setQty = (id, qty) => setLines((l) => ({ ...l, [id]: Math.max(0, qty) }))

  const submit = async () => {
    if (!chosen.length) return setError(k('atLeastOne'))
    const order = await attempt(
      () => actions.createOrder(rid, { table_id: tableId || null, notes, items: chosen.map((i) => ({ menu_item_id: i.id, quantity: lines[i.id] })) }),
      { toast, success: [k('created'), k('createdBody')] },
    )
    if (order) onCreated?.(order)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      width={820}
      title={t('business.overview.newOrder')}
      description={k('description')}
      footer={
        <>
          <span className="spacer text-sm">
            {chosen.length ? (
              <>
                <span className="text-muted">{t('business.items', { count: chosen.reduce((s, i) => s + lines[i.id], 0) })} · </span>
                <span className="price">{formatMoney(total)}</span>
              </>
            ) : (
              <span className="text-muted">{k('noDishes')}</span>
            )}
          </span>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button onClick={submit} icon="check">
            {k('create')}
          </Button>
        </>
      }
    >
      <div className="dash-grid">
        <div className="stack">
          <div className="row row--wrap">
            <div style={{ flex: '1 1 200px' }}>
              <SearchInput label={t('business.menu.search')} value={query} onChange={(e) => setQuery(e.target.value)} data-autofocus />
            </div>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t('business.menu.f.category')} style={{ width: 170 }}>
              <option value="all">{k('allCategories')}</option>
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
                    <button type="button" onClick={() => setQty(i.id, lines[i.id] - 1)} aria-label={t('business.orderDetail.oneLess', { name: i.name })}>
                      <Icon name="minus" size={14} />
                    </button>
                    <span aria-live="polite">{lines[i.id]}</span>
                    <button type="button" onClick={() => setQty(i.id, lines[i.id] + 1)} aria-label={t('business.orderDetail.oneMore', { name: i.name })}>
                      <Icon name="plus" size={14} />
                    </button>
                  </div>
                ) : (
                  <Button size="sm" variant="secondary" icon="plus" onClick={() => { setQty(i.id, 1); setError('') }}>
                    {t('ui.add')}
                  </Button>
                )}
              </div>
            ))}
            {!visible.length && <EmptyState icon="search" title={k('noneFound')} />}
          </div>
        </div>
        <div className="stack">
          <Field label={t('business.orderDetail.table')} hint={k('tableHint')}>
            <Select value={tableId} onChange={(e) => setTableId(e.target.value)}>
              <option value="">{k('noTable')}</option>
              {tables.map((x) => (
                <option key={x.id} value={x.id}>
                  {t('business.tableNumber', { number: x.table_number })} ({statusLabel(x.status)})
                </option>
              ))}
            </Select>
          </Field>
          <Field label={k('kitchenNotes')}>
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={k('notesPlaceholder')} />
          </Field>
          <div className="card" style={{ padding: 16 }}>
            <p className="field__label" style={{ marginBottom: 8 }}>{k('summary')}</p>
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
              <p className="text-sm text-muted">{k('summaryEmpty')}</p>
            )}
            {error && <p className="field__error" role="alert" style={{ marginTop: 8 }}>{error}</p>}
          </div>
        </div>
      </div>
    </Modal>
  )
}
