import { Alert, Button, Field, Input, Modal, Select, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { PAYMENT_METHODS } from '../../../data/selectors'
import { formatMoney } from '../../../utils/format'

/**
 * Records a payment taken outside RMS (cash, card terminal, mobile
 * money). RMS keeps the record; it does not process payments.
 */
export function RecordPaymentModal({ open, onClose, order, outstanding }) {
  const { actions } = useData()
  const toast = useToast()
  const form = useForm(
    { amount: outstanding.toFixed(2), payment_method: 'card', reference: '' },
    schema({
      amount: (v) => (!(Number(v) > 0) ? 'Enter an amount greater than zero.' : Number(v) > outstanding + 0.001 ? `The most you can record is ${formatMoney(outstanding)}.` : ''),
    }),
  )
  const submit = form.handleSubmit((values) => {
    const ok = attempt(() => actions.recordPayment(order.id, values), {
      toast,
      setErrors: form.setErrors,
      success: ['Payment recorded', `${formatMoney(values.amount)} for order #${order.id}`],
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a payment"
      description={`Order #${order.id} · ${formatMoney(outstanding)} outstanding`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="payment-form" icon="check">
            Record payment
          </Button>
        </>
      }
    >
      <form id="payment-form" className="form-grid" onSubmit={submit} noValidate>
        <Alert tone="info">Record payments you have already taken. RMS keeps the record but does not charge cards.</Alert>
        <div className="form-grid form-grid--2">
          <Field label="Amount" required error={form.errors.amount} labelAction={
            <button type="button" className="text-xs" style={{ color: 'var(--color-primary)' }} onClick={() => form.set('amount', outstanding.toFixed(2))}>
              Full balance
            </button>
          }>
            <Input type="number" inputMode="decimal" min="0.01" step="0.01" {...form.bind('amount')} data-autofocus />
          </Field>
          <Field label="Method" required>
            <Select {...form.bind('payment_method')} options={PAYMENT_METHODS} />
          </Field>
        </div>
        <Field label="Reference" hint="Terminal receipt, transfer or mobile money reference. Optional.">
          <Input {...form.bind('reference')} placeholder="e.g. TXN-482913" />
        </Field>
      </form>
    </Modal>
  )
}
