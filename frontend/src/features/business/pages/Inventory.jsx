import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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
import { attempt, useData } from '../../../data/store'
import { INVENTORY_UNITS, inventoryFor, menuCategories, menuItems } from '../../../data/selectors'
import { downloadCsv } from '../../../utils/csv'
import { formatMoney, formatNumber, formatRelative } from '../../../utils/format'
import { DAY_MS, useNow } from '../../../utils/useNow'
import { StockMovementModal } from '../components/StockMovementModal'
import { TrackStockModal } from '../components/TrackStockModal'
import { PhotoPicker, PrivateImage } from '../components/PhotoPicker'
import { NO_PHOTO_CHANGE, savePhotoChange } from '../components/photoChange'
import { useT } from '../../../i18n/I18nProvider'
import { statusLabel } from '../../../components/ui'

function ItemForm({ open, onClose, rid }) {
  const { actions } = useData()
  const { t, k } = useT('business.inventory')
  const toast = useToast()
  const navigate = useNavigate()
  const form = useForm(
    { name: '', unit: 'kg', reorder_level: '' },
    schema({
      name: [rules.required(k('f.itemName')), (v) => (v.length > 150 ? t('validation.maxLength', { count: 150 }) : '')],
      reorder_level: (v) => (v !== '' && !(Number(v) >= 0) ? k('zeroOrMore') : ''),
    }),
  )
  const [photo, setPhoto] = useState(NO_PHOTO_CHANGE)
  const submit = form.handleSubmit(async (values) => {
    const item = await attempt(() => actions.saveInventoryItem(rid, values), { toast, setErrors: form.setErrors, success: [k('created'), k('createdBody')] })
    if (!item) return
    // The item exists now; a refused photo is reported and can be added again on its page.
    await attempt(() =>
      savePhotoChange(photo, {
        upload: (file) => actions.uploadInventoryPhoto(item.id, file),
        link: (url) => actions.linkInventoryPhoto(item.id, url),
      }),
      { toast },
    )
    navigate(`/app/inventory/${item.id}`)
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={k('newTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="inventory-form">
            {k('create')}
          </Button>
        </>
      }
    >
      <form id="inventory-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label={k('f.name')} required error={form.errors.name}>
          <Input {...form.bind('name')} placeholder={k('namePlaceholder')} data-autofocus />
        </Field>
        <Field label={k('f.unit')} hint={k('unitHint')} error={form.errors.unit}>
          <Select {...form.bind('unit')} options={INVENTORY_UNITS} />
        </Field>
        <Field label={k('f.reorder')} hint={k('reorderHint')} error={form.errors.reorder_level}>
          <Input type="number" inputMode="decimal" min="0" step="0.001" {...form.bind('reorder_level')} />
        </Field>
        <PhotoPicker label={k('photo')} hint={k('photoHint')} pending={k('photoPending')} value={photo} onChange={setPhoto} />
      </form>
    </Modal>
  )
}

export default function Inventory() {
  const { db, version } = useData()
  const { t, k } = useT('business.inventory')
  const { rid, restaurant, allowed } = useWorkspace()
  const navigate = useNavigate()
  const [filter, setFilter] = useState('active')
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const [adjusting, setAdjusting] = useState(null)
  const [tracking, setTracking] = useState(null)
  const now = useNow()

  const items = useMemo(() => inventoryFor(db, rid).sort((a, b) => a.ratio - b.ratio), [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const active = items.filter((i) => i.is_active)
  const low = active.filter((i) => i.status === 'low')
  const out = active.filter((i) => i.status === 'out')
  const visible = items.filter(
    (i) =>
      (filter === 'active' ? i.is_active : filter === 'alerts' ? ['low', 'out'].includes(i.status) : filter === 'archived' ? !i.is_active : true) &&
      i.name.toLowerCase().includes(query.toLowerCase()),
  )
  // Dishes on the menu made from each stock item (the owner's menu carries the links).
  const usedIn = useMemo(() => {
    const map = new Map()
    for (const dish of menuItems(db, rid)) {
      for (const id of dish.ingredients ?? []) map.set(id, [...(map.get(id) ?? []), dish.name])
    }
    return map
  }, [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  // Dishes on the menu that no stock item covers (only the owner's menu carries the links).
  const canLinkDishes = allowed('manageMenu')
  const untracked = useMemo(() => {
    const names = new Map(menuCategories(db, rid).map((c) => [c.id, c.name]))
    return menuItems(db, rid)
      .filter((d) => !(d.ingredients ?? []).length)
      .map((d) => ({ ...d, categoryName: names.get(d.category) }))
      .sort((a, b) => (a.categoryName ?? '').localeCompare(b.categoryName ?? '') || a.name.localeCompare(b.name))
  }, [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const lastMovement = (id) => db.movements.filter((m) => m.item_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  const movementsThisWeek = db.movements.filter((m) => m.restaurant_id === rid && now - new Date(m.created_at) < 7 * DAY_MS).length

  return (
    <>
      <PageHeader
        title={t('business.nav.inventory')}
        description={k('description')}
        actions={
          <>
            <Button variant="secondary" icon="download" onClick={() => downloadCsv(items.map((i) => ({ item: i.name, unit: i.unit, balance: i.balance.toFixed(3), status: i.status })), `${restaurant.name}-stock`)}>
              {k('export')}
            </Button>
            {allowed('manageInventory') && <Button icon="plus" onClick={() => setCreating(true)}>{k('newItem')}</Button>}
          </>
        }
      />

      <div style={{ marginBottom: 20 }}>
        <Alert tone="info" title={k('menuNoteTitle')}>
          {k('menuNote')} <Link to="/app/menu">{k('openMenu')}</Link>
        </Alert>
      </div>

      {(low.length > 0 || out.length > 0) && (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="warning" title={k('attention', { count: low.length + out.length })}>
            {k('attentionBody', { items: [...out, ...low].map((i) => i.name).join(', ') })}
          </Alert>
        </div>
      )}

      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('activeItems')} icon="package" value={active.length} hint={k('archivedCount', { count: items.length - active.length })} />
        <StatCard label={statusLabel('low')} icon="alert" value={low.length} hint={k('lowHint')} />
        <StatCard label={statusLabel('out')} icon="ban" value={out.length} hint={k('outHint')} />
        <StatCard label={k('movements7')} icon="refresh" value={movementsThisWeek} hint={k('movementsHint')} />
      </div>

      <Card flush>
        <div className="toolbar">
          <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label={k('filter')}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'active', label: k('tabs.active'), count: active.length },
              { value: 'alerts', label: k('tabs.alerts'), count: low.length + out.length },
              { value: 'archived', label: k('tabs.archived') },
              { value: 'all', label: t('ui.all') },
            ]}
          />
        </div>
        <DataTable
          caption={k('stockLevels')}
          rows={visible}
          onRowClick={(i) => navigate(`/app/inventory/${i.id}`)}
          columns={[
            {
              key: 'name',
              header: k('col.item'),
              primary: true,
              render: (i) => (
                <span className="row" style={{ '--gap': '10px' }}>
                  {i.image_url && <PrivateImage src={i.image_url} className="stock-thumb" />}
                  <span className="strong">{i.name}</span>
                </span>
              ),
            },
            {
              key: 'balance',
              header: k('col.onHand'),
              align: 'right',
              render: (i) => (
                <span className="tabular">
                  {formatNumber(i.balance, 3)} <span className="text-subtle">{i.unit}</span>
                </span>
              ),
            },
            {
              key: 'level',
              header: k('col.level'),
              mobile: false,
              render: (i) => (
                <div style={{ width: 120 }}>
                  <ProgressBar value={Math.min(1, i.ratio) * 100} label={k('levelOf', { name: i.name })} tone={i.status === 'out' ? 'danger' : i.status === 'low' ? 'warning' : 'success'} />
                </div>
              ),
            },
            {
              key: 'usedIn',
              header: k('col.usedIn'),
              mobile: false,
              render: (i) => <span className="used-in text-sm truncate" style={{ display: 'block' }} title={(usedIn.get(i.id) ?? []).join(', ')}>{(usedIn.get(i.id) ?? []).join(', ') || k('notUsed')}</span>,
            },
            { key: 'status', header: k('col.status'), render: (i) => <StatusBadge status={i.status} /> },
            { key: 'last', header: k('col.lastMovement'), render: (i) => (lastMovement(i.id) ? formatRelative(lastMovement(i.id).created_at) : k('never')) },
            {
              key: 'actions',
              header: <span className="sr-only">{k('col.actions')}</span>,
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
                    {k('adjust')}
                  </Button>
                ),
            },
          ]}
        />
      </Card>

      {canLinkDishes && untracked.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <Card flush title={k('untrackedTitle', { count: untracked.length })} subtitle={k('untrackedSubtitle')}>
            <DataTable
              caption={k('untrackedTitle', { count: untracked.length })}
              rows={untracked}
              columns={[
                {
                  key: 'name',
                  header: k('col.dish'),
                  primary: true,
                  render: (d) => (
                    <span>
                      <span className="strong">{d.name}</span>
                      <span className="text-xs text-muted" style={{ display: 'block' }}>{d.categoryName}</span>
                    </span>
                  ),
                },
                { key: 'price', header: k('col.price'), align: 'right', mobile: false, render: (d) => <span className="price">{formatMoney(d.price)}</span> },
                {
                  key: 'actions',
                  header: <span className="sr-only">{k('col.actions')}</span>,
                  align: 'right',
                  render: (d) => (
                    <span className="row" style={{ '--gap': '8px', justifyContent: 'flex-end' }}>
                      <Button size="sm" variant="secondary" icon="package" onClick={() => setTracking(d)}>
                        {k('trackProduct')}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/app/menu?edit=${d.id}`)}>
                        {k('linkIngredients')}
                      </Button>
                    </span>
                  ),
                },
              ]}
            />
          </Card>
        </div>
      )}

      {tracking && <TrackStockModal dish={tracking} onClose={() => setTracking(null)} />}
      {creating && <ItemForm open onClose={() => setCreating(false)} rid={rid} />}
      {adjusting && <StockMovementModal open onClose={() => setAdjusting(null)} item={adjusting} />}
    </>
  )
}
