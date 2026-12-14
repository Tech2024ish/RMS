/*
 * Platform admin controls over restaurants, staff access, reviews and menus.
 * Every action goes through /api/v1/admin/* and is recorded in the audit log.
 * Payments, refunds and the audit/security logs are deliberately read-only.
 */
import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, ConfirmDialog, EmptyState, Field, Input, Modal, StatusBadge, Textarea, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { useT } from '../../../i18n/I18nProvider'
import { formatMoney } from '../../../utils/format'

const danger = { color: 'var(--color-danger)' }

/** Deleting a restaurant: the admin types its name to confirm, and may give a reason. */
export function DeleteRestaurantDialog({ restaurant, onClose, onDeleted }) {
  const { actions } = useData()
  const { t, k } = useT('admin.controls')
  const toast = useToast()
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const matches = typed.trim().toLowerCase() === restaurant.name.trim().toLowerCase()
  const remove = async () => {
    setBusy(true)
    setError('')
    const ok = await attempt(() => actions.deleteRestaurant(restaurant.id, reason.trim()), {
      toast,
      setErrors: (e) => setError(e.detail ?? Object.values(e)[0]),
      success: k('restaurantDeleted'),
    })
    setBusy(false)
    if (ok) onDeleted()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={k('deleteRestaurantTitle', { name: restaurant.name })}
      width={500}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            {t('ui.cancel')}
          </Button>
          <Button variant="destructive" onClick={remove} loading={busy} disabled={!matches}>
            {k('deleteRestaurantConfirm')}
          </Button>
        </>
      }
    >
      <div className="stack">
        {error && <Alert tone="danger">{error}</Alert>}
        <p className="text-sm text-muted">{k('deleteRestaurantBody')}</p>
        <Field label={k('reason')} hint={k('reasonHint')}>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
        <Field label={k('typeName', { name: restaurant.name })}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
        </Field>
      </div>
    </Modal>
  )
}

/** Deactivate / reactivate a restaurant, with an optional reason sent to the owner. */
export function RestaurantActiveDialog({ restaurant, onClose }) {
  const { actions } = useData()
  const { t, k } = useT('admin.controls')
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const deactivating = restaurant.is_active
  const run = async () => {
    setBusy(true)
    const ok = await attempt(() => actions.setRestaurantActive(restaurant.id, !deactivating, reason.trim()), {
      toast,
      success: deactivating ? k('restaurantDeactivated') : k('restaurantReactivated'),
    })
    setBusy(false)
    if (ok) onClose()
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={k(deactivating ? 'deactivateTitle' : 'reactivateTitle', { name: restaurant.name })}
      width={480}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} data-autofocus>
            {t('ui.cancel')}
          </Button>
          <Button variant={deactivating ? 'destructive' : 'primary'} onClick={run} loading={busy}>
            {k(deactivating ? 'deactivate' : 'reactivate')}
          </Button>
        </>
      }
    >
      <div className="stack">
        <p className="text-sm text-muted">{k(deactivating ? 'deactivateBody' : 'reactivateBody')}</p>
        <Field label={k('reason')} hint={k('reasonOwnerHint')}>
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
      </div>
    </Modal>
  )
}

/** "Remove access" for one restaurant membership. Owners cannot be removed this way. */
export function RemoveMemberButton({ membership, compact = false }) {
  const { actions } = useData()
  const { k } = useT('admin.controls')
  const toast = useToast()
  const [open, setOpen] = useState(false)
  if (membership.role === 'owner' || typeof membership.id !== 'number') return null
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon="x"
        style={danger}
        aria-label={k('removeAccessFor', { email: membership.email })}
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
      >
        {compact ? null : k('removeAccess')}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={() => {
          attempt(() => actions.removeMembership(membership.id), { toast, success: k('accessRemoved') })
          setOpen(false)
        }}
        title={k('removeAccessTitle', { email: membership.email })}
        body={k('removeAccessBody')}
        confirmLabel={k('removeAccess')}
      />
    </>
  )
}

/** Hide / show and delete buttons for one review. */
export function ReviewActions({ review }) {
  const { actions } = useData()
  const { k } = useT('admin.controls')
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)
  const stop = (fn) => (e) => {
    e.stopPropagation()
    fn()
  }
  return (
    <span className="row" style={{ '--gap': '4px', justifyContent: 'flex-end' }}>
      <Button
        size="sm"
        variant="ghost"
        icon={review.hidden ? 'eye' : 'eyeOff'}
        onClick={stop(() => attempt(() => actions.setReviewHidden(review.id, !review.hidden), { toast, success: review.hidden ? k('reviewShown') : k('reviewHidden') }))}
      >
        {review.hidden ? k('show') : k('hide')}
      </Button>
      <Button size="sm" variant="ghost" icon="trash" style={danger} aria-label={k('deleteReview')} onClick={stop(() => setDeleting(true))} />
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => {
          attempt(() => actions.deleteReview(review.id), { toast, success: k('reviewDeleted') })
          setDeleting(false)
        }}
        title={k('deleteReview')}
        body={k('deleteReviewBody')}
        confirmLabel={k('delete')}
      />
    </span>
  )
}

/** The restaurant's whole menu, hidden dishes included, with hide/show/delete per row. */
export function RestaurantMenuCard({ restaurantId }) {
  const { actions } = useData()
  const { k } = useT('admin.controls')
  const toast = useToast()
  const [menu, setMenu] = useState(null)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(null) // { kind: 'category' | 'item', row }

  // The store rebuilds `actions` on every data change; reload only when the restaurant changes.
  const load = useCallback(() => {
    actions
      .loadRestaurantMenu(restaurantId)
      .then(setMenu)
      .catch((err) => setError(err.message))
  }, [restaurantId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(load, [load])

  const run = async (fn, success) => {
    const ok = await attempt(fn, { toast, success })
    if (ok) load()
  }

  const row = (kind, item, hidden, name, meta) => (
    <div key={`${kind}${item.id}`} className="list-row" style={kind === 'item' ? { paddingLeft: 20 } : undefined}>
      <span className="spacer text-sm">
        <span className={kind === 'category' ? 'strong' : undefined}>{name}</span>
        {meta && <span className="text-subtle"> · {meta}</span>}
      </span>
      {hidden && <StatusBadge status="hidden" />}
      <Button
        size="sm"
        variant="ghost"
        icon={hidden ? 'eye' : 'eyeOff'}
        onClick={() =>
          run(
            () => (kind === 'category' ? actions.setMenuCategoryActive(item.id, hidden) : actions.setMenuItemAvailable(item.id, hidden)),
            hidden ? k('menuShown') : k('menuHidden'),
          )
        }
      >
        {hidden ? k('show') : k('hide')}
      </Button>
      <Button size="sm" variant="ghost" icon="trash" style={danger} aria-label={k('deleteNamed', { name })} onClick={() => setDeleting({ kind, row: item })} />
    </div>
  )

  return (
    <Card title={k('menu')} subtitle={k('menuSubtitle')}>
      {error && <Alert tone="danger">{error}</Alert>}
      {!menu && !error && <p className="text-sm text-muted">{k('loading')}</p>}
      {menu && menu.length === 0 && <EmptyState icon="utensils" title={k('noMenu')} />}
      {menu?.map((category) => (
        <div key={category.id}>
          {row('category', category, !category.is_active, category.name, k('dishes', { count: category.items.length }))}
          {category.items.map((item) => row('item', item, !item.is_available, item.name, formatMoney(item.price)))}
        </div>
      ))}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          const { kind, row: target } = deleting
          run(() => (kind === 'category' ? actions.deleteMenuCategory(target.id) : actions.deleteMenuItem(target.id)), k('menuDeleted'))
          setDeleting(null)
        }}
        title={k('deleteNamed', { name: deleting?.row.name ?? '' })}
        body={deleting?.kind === 'category' ? k('deleteCategoryBody') : k('deleteItemBody')}
        confirmLabel={k('delete')}
      />
    </Card>
  )
}
