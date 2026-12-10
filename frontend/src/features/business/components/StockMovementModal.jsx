import { Alert, Button, Field, Input, Modal, SegmentedControl, Textarea, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { MOVEMENT_TYPES } from '../../../data/selectors'
import { formatNumber } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'

/** Receipt, issue, waste or adjustment. Quantities are entered as positive numbers; the sign comes from the type. */
export function StockMovementModal({ open, onClose, item, initialType = 'receipt' }) {
  const { actions } = useData()
  const { t, k } = useT('business.stock')
  const toast = useToast()
  const form = useForm(
    { movement_type: initialType, quantity: '', direction: 'add', reference: '', notes: '' },
    schema({
      quantity: (v) => (!(Number(v) > 0) ? k('quantityPositive') : ''),
      notes: (v, all) => (all.movement_type === 'adjustment' && !v?.trim() ? k('explain') : ''),
      reference: (v) => (v.length > 120 ? t('validation.maxLength', { count: 120 }) : ''),
    }),
  )
  const type = MOVEMENT_TYPES.find((m) => m.value === form.values.movement_type)
  const sign = type.sign || (form.values.direction === 'add' ? 1 : -1)
  const delta = sign * (Number(form.values.quantity) || 0)
  const after = item.balance + delta

  const submit = form.handleSubmit(async (v) => {
    const ok = await attempt(
      () => actions.recordMovement(item.id, { movement_type: v.movement_type, quantity_delta: delta, reference: v.reference, notes: v.notes }),
      { toast, setErrors: (e) => form.setErrors({ quantity: e.quantity_delta, ...e }), success: [k('updated'), `${item.name}: ${formatNumber(after, 3)} ${item.unit}`] },
    )
    if (ok) onClose()
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={k('title')}
      description={k('onHand', { name: item.name, amount: formatNumber(item.balance, 3), unit: item.unit })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="movement-form">
            {k('record')}
          </Button>
        </>
      }
    >
      <form id="movement-form" className="form-grid" onSubmit={submit} noValidate>
        <div className="field">
          <span className="field__label">{k('type')}</span>
          <SegmentedControl label={k('type')} value={form.values.movement_type} onChange={(v) => form.set('movement_type', v)} options={MOVEMENT_TYPES} />
          <p className="field__hint">{type.hint}</p>
        </div>
        {type.value === 'adjustment' && (
          <SegmentedControl
            label={k('direction')}
            value={form.values.direction}
            onChange={(v) => form.set('direction', v)}
            options={[
              { value: 'add', label: k('increase') },
              { value: 'remove', label: k('decrease') },
            ]}
          />
        )}
        <div className="form-grid form-grid--2">
          <Field label={k('quantity', { unit: item.unit })} required error={form.errors.quantity}>
            <Input type="number" inputMode="decimal" min="0" step="0.001" {...form.bind('quantity')} data-autofocus />
          </Field>
          <Field label={k('reference')} error={form.errors.reference} hint={k('referenceHint')}>
            <Input {...form.bind('reference')} />
          </Field>
        </div>
        <Field label={k('notes')} required={type.value === 'adjustment'} error={form.errors.notes}>
          <Textarea rows={2} {...form.bind('notes')} />
        </Field>
        {form.values.quantity && (
          <Alert tone={after < 0 ? 'danger' : 'info'} title={after < 0 ? k('negative') : k('after')}>
            {formatNumber(item.balance, 3)} {delta >= 0 ? '+' : '−'} {formatNumber(Math.abs(delta), 3)} = <strong>{formatNumber(after, 3)} {item.unit}</strong>
          </Alert>
        )}
      </form>
    </Modal>
  )
}
