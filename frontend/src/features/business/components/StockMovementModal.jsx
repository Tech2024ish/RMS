import { Alert, Button, Field, Input, Modal, SegmentedControl, Textarea, schema, useForm, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt } from '../../../data/store'
import { useGateway } from '../../../data/gateway'
import { MOVEMENT_TYPES } from '../../../data/selectors'
import { formatNumber } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'

/** Receipt, issue, waste or adjustment. Quantities are entered as positive numbers; the sign comes from the type. */
export function StockMovementModal({ open, onClose, onRecorded, item, initialType = 'receipt' }) {
  const gateway = useGateway()
  const { rid } = useWorkspace()
  const toast = useToast()
  const form = useForm(
    { movement_type: initialType, quantity: '', direction: 'add', reference: '', notes: '' },
    schema({
      quantity: (v) => (!(Number(v) > 0) ? 'Enter a quantity greater than zero.' : ''),
      notes: (v, all) => (all.movement_type === 'adjustment' && !v?.trim() ? 'Explain why the count changed.' : ''),
      reference: (v) => (v.length > 120 ? 'Use 120 characters or fewer.' : ''),
    }),
  )
  const type = MOVEMENT_TYPES.find((t) => t.value === form.values.movement_type)
  const sign = type.sign || (form.values.direction === 'add' ? 1 : -1)
  const delta = sign * (Number(form.values.quantity) || 0)
  const after = item.balance + delta

  const [submit, saving] = useSubmit(
    form.handleSubmit(async (v) => {
      const ok = await attempt(
        () => gateway.recordMovement(rid, item.id, { movement_type: v.movement_type, quantity_delta: delta, reference: v.reference, notes: v.notes }),
        { toast, setErrors: (e) => form.setErrors({ quantity: e.quantity_delta, ...e }), success: ['Stock updated', `${item.name}: ${formatNumber(after, 3)} ${item.unit}`] },
      )
      if (ok) {
        onRecorded?.()
        onClose()
      }
    }),
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Adjust stock"
      description={`${item.name} · ${formatNumber(item.balance, 3)} ${item.unit} on hand`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="movement-form" loading={saving}>
            Record movement
          </Button>
        </>
      }
    >
      <form id="movement-form" className="form-grid" onSubmit={submit} noValidate>
        <div className="field">
          <span className="field__label">Movement type</span>
          <SegmentedControl label="Movement type" value={form.values.movement_type} onChange={(v) => form.set('movement_type', v)} options={MOVEMENT_TYPES} />
          <p className="field__hint">{type.hint}</p>
        </div>
        {type.value === 'adjustment' && (
          <SegmentedControl
            label="Direction"
            value={form.values.direction}
            onChange={(v) => form.set('direction', v)}
            options={[
              { value: 'add', label: 'Increase count' },
              { value: 'remove', label: 'Decrease count' },
            ]}
          />
        )}
        <div className="form-grid form-grid--2">
          <Field label={`Quantity (${item.unit})`} required error={form.errors.quantity}>
            <Input type="number" inputMode="decimal" min="0" step="0.001" {...form.bind('quantity')} data-autofocus />
          </Field>
          <Field label="Reference" error={form.errors.reference} hint="Delivery note or PO number.">
            <Input {...form.bind('reference')} />
          </Field>
        </div>
        <Field label="Notes" required={type.value === 'adjustment'} error={form.errors.notes}>
          <Textarea rows={2} {...form.bind('notes')} />
        </Field>
        {form.values.quantity && (
          <Alert tone={after < 0 ? 'danger' : 'info'} title={after < 0 ? 'Balance would go negative' : 'After this movement'}>
            {formatNumber(item.balance, 3)} {delta >= 0 ? '+' : '−'} {formatNumber(Math.abs(delta), 3)} = <strong>{formatNumber(after, 3)} {item.unit}</strong>
          </Alert>
        )}
      </form>
    </Modal>
  )
}
