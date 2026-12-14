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
  SegmentedControl,
  Select,
  StatCard,
  StatusBadge,
  useToast,
} from '../../../components/ui'
import { BarChart } from '../../../components/charts/Charts'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { INVENTORY_UNITS, movementsFor, MOVEMENT_TYPES, stockLevel } from '../../../data/selectors'
import { addDays, formatDate, formatDateTime, formatNumber, formatShortDate, fullName, toISODate, toNumber } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { codeLabel } from '../../../i18n/labels'
import { StockMovementModal } from '../components/StockMovementModal'
import { PhotoPicker, PrivateImage } from '../components/PhotoPicker'
import { NO_PHOTO_CHANGE, photoChanged, savePhotoChange } from '../components/photoChange'
import { DAY_MS, useNow } from '../../../utils/useNow'

export default function InventoryItemPage() {
  const { itemId } = useParams()
  const { db, actions } = useData()
  const { t, k } = useT('business.inventoryItem')
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const [moving, setMoving] = useState(null)
  const [archiving, setArchiving] = useState(false)
  const [type, setType] = useState('all')
  const [name, setName] = useState(null)
  const [level, setLevel] = useState(null)
  const [photo, setPhoto] = useState(NO_PHOTO_CHANGE)
  const now = useNow()

  const raw = db.inventory.find((i) => i.id === Number(itemId) && i.restaurant_id === rid)
  if (!raw) return <EmptyState icon="package" title={k('notFound')} action={<ButtonLink to="/app/inventory" variant="secondary">{k('back')}</ButtonLink>} />
  const item = { ...raw, ...stockLevel(db, raw) }
  const movements = movementsFor(db, item.id)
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
        breadcrumbs={[{ label: t('business.nav.inventory'), to: '/app/inventory' }, { label: item.name }]}
        title={item.name}
        description={k('measuredIn', { unit: INVENTORY_UNITS.find((u) => u.value === item.unit)?.label.toLowerCase() })}
        actions={
          item.is_active &&
          manager && (
            <>
              <Button variant="secondary" onClick={() => setMoving('waste')}>
                {k('recordWaste')}
              </Button>
              <Button icon="plus" onClick={() => setMoving('receipt')}>
                {k('receive')}
              </Button>
            </>
          )
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('onHand')} icon="package" value={`${formatNumber(item.balance, 2)} ${item.unit}`} hint={<StatusBadge status={item.status} />} />
        <StatCard label={k('used30')} icon="utensils" value={`${formatNumber(used30, 2)} ${item.unit}`} hint={k('perDay', { amount: formatNumber(daily, 2), unit: item.unit })} />
        <StatCard label={k('wasted30')} icon="trash" value={`${formatNumber(wasted30, 2)} ${item.unit}`} hint={used30 ? k('ofOutflow', { percent: formatNumber((wasted30 / (used30 + wasted30)) * 100, 1) }) : k('noUsage')} />
        <StatCard label={k('cover')} icon="clock" value={daysLeft === null ? '—' : daysLeft} hint={k('coverHint')} />
      </div>

      <div className="dash-grid">
        <div className="stack">
          <Card title={k('outflow')} subtitle={k('outflowSubtitle')}>
            <BarChart data={usage} formatValue={(v) => `${formatNumber(v, 1)}`} color="var(--chart-3)" />
          </Card>
          <Card flush title={k('movements')} subtitle={k('movementsSubtitle')}>
            <div className="toolbar">
              <SegmentedControl label={t('business.stock.type')} value={type} onChange={setType} options={[{ value: 'all', label: t('ui.all') }, ...MOVEMENT_TYPES]} />
            </div>
            <DataTable
              caption={k('movements')}
              rows={visible}
              empty={<EmptyState icon="refresh" title={k('noMovements')} body={k('noMovementsBody')} />}
              columns={[
                { key: 'created_at', header: k('col.when'), primary: true, render: (m) => formatDateTime(m.created_at) },
                { key: 'type', header: k('col.type'), render: (m) => codeLabel('movement', m.movement_type) },
                {
                  key: 'delta',
                  header: k('col.change'),
                  align: 'right',
                  render: (m) => (
                    <span className="tabular strong" style={{ color: toNumber(m.quantity_delta) >= 0 ? 'var(--color-success)' : 'var(--color-danger)' }}>
                      {toNumber(m.quantity_delta) >= 0 ? '+' : ''}
                      {formatNumber(m.quantity_delta, 3)}
                    </span>
                  ),
                },
                { key: 'reference', header: t('business.stock.reference'), render: (m) => <span className="mono">{m.reference || '—'}</span> },
                { key: 'notes', header: t('business.stock.notes'), mobile: false, render: (m) => <span className="text-muted">{m.notes || '—'}</span> },
                { key: 'by', header: t('business.orderDetail.col.by'), mobile: false, render: (m) => fullName(db.users.find((u) => u.id === m.recorded_by_id)) },
              ]}
            />
          </Card>
        </div>
        <div className="stack">
          {item.image_url && (
            <Card flush>
              <PrivateImage src={item.image_url} alt={item.name} className="stock-photo" />
            </Card>
          )}
          <Card title={k('details')}>
            <DetailList
              items={[
                [t('business.inventory.col.status'), <StatusBadge key="s" status={item.status} />],
                [k('unit'), item.unit],
                [t('business.inventory.f.reorder'), item.reorder_level !== null && item.reorder_level !== undefined ? `${formatNumber(item.reorder_level, 3)} ${item.unit}` : k('notSet')],
                [k('movements'), movements.length],
                [k('created'), formatDate(item.created_at)],
              ]}
            />
          </Card>
          {manager && (
            <Card title={t('business.nav.settings')}>
              <div className="stack">
                <Field label={t('business.inventory.f.name')}>
                  <Input value={name ?? item.name} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label={k('unit')} hint={movements.length ? k('unitLocked') : undefined}>
                  <Select value={item.unit} disabled={movements.length > 0} options={INVENTORY_UNITS} onChange={(e) => attempt(() => actions.saveInventoryItem(rid, { unit: e.target.value, name: item.name }, item.id), { toast, success: k('unitUpdated') })} />
                </Field>
                <Field label={t('business.inventory.f.reorder')} hint={k('reorderHint')}>
                  <div className="row" style={{ '--gap': '8px' }}>
                    <Input type="number" inputMode="decimal" min="0" step="0.001" value={level ?? item.reorder_level ?? ''} onChange={(e) => setLevel(e.target.value)} style={{ flex: 1 }} />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={level === null}
                      onClick={async () => (await attempt(() => actions.saveInventoryItem(rid, { name: item.name, reorder_level: level }, item.id), { toast, success: k('reorderSaved') })) && setLevel(null)}
                    >
                      {t('ui.save')}
                    </Button>
                  </div>
                </Field>
                <PhotoPicker label={k('photo')} privateSrc={item.image_url} value={photo} onChange={setPhoto} />
                {photoChanged(photo) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={async () => {
                      const ok = await attempt(
                        () =>
                          savePhotoChange(
                            photo,
                            {
                              upload: (file) => actions.uploadInventoryPhoto(item.id, file),
                              link: (url) => actions.linkInventoryPhoto(item.id, url),
                              remove: () => actions.removeInventoryPhoto(item.id),
                            },
                            Boolean(item.image_url),
                          ),
                        { toast, success: photo.remove ? k('photoRemoved') : k('photoSaved') },
                      )
                      if (ok) setPhoto(NO_PHOTO_CHANGE)
                    }}
                  >
                    {k('savePhoto')}
                  </Button>
                )}
                <div className="row row--between">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!name || name === item.name}
                    onClick={async () => (await attempt(() => actions.saveInventoryItem(rid, { name }, item.id), { toast, success: k('renamed') })) && setName(null)}
                  >
                    {k('saveName')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => (item.is_active ? setArchiving(true) : attempt(() => actions.saveInventoryItem(rid, { name: item.name, is_active: true }, item.id), { toast, success: k('restored') }))}>
                    {item.is_active ? k('archive') : k('restore')}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      {moving && <StockMovementModal open onClose={() => setMoving(null)} item={item} initialType={moving} />}
      <ConfirmDialog
        open={archiving}
        tone="warning"
        onClose={() => setArchiving(false)}
        onConfirm={() => {
          attempt(() => actions.saveInventoryItem(rid, { name: item.name, is_active: false }, item.id), { toast, success: k('archived', { name: item.name }) })
          setArchiving(false)
        }}
        title={k('archiveTitle', { name: item.name })}
        body={k('archiveBody')}
        confirmLabel={k('archiveConfirm')}
      />
    </>
  )
}
