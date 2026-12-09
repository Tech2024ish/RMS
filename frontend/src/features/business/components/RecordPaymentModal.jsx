import { useState } from 'react'
import { Alert, Button, Field, Input, Modal, Select, schema, useForm, useToast } from '../../../components/ui'
import { attempt } from '../../../data/store'
import { useGateway } from '../../../data/gateway'
import { PAYMENT_METHODS } from '../../../data/selectors'
import { newIdempotencyKey } from '../../../api/services/operations'
import { formatMoney } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'

/**
 * Records a payment taken outside RMS (cash, card terminal, mobile
 * money). RMS keeps the record; it does not process payments.
 *
 * `outstanding` is null when the signer may not read the balance (staff):
 * the API then rejects any amount above it.
 */
export function RecordPaymentModal({ open, onClose, onRecorded, rid, order, outstanding }) {
  const gateway = useGateway()
  const toast = useToast()
  // One key for this payment: a retried submit can never record it twice.
  const [idempotencyKey] = useState(newIdempotencyKey)
  const limit = outstanding ?? Number(order.total)
  const form = useForm(
    { amount: outstanding === null ? '' : outstanding.toFixed(2), payment_method: 'card', reference: '' },
    schema({
      amount: (v) => (!(Number(v) > 0) ? 'Enter an amount greater than zero.' : Number(v) > limit + 0.001 ? `The most you can record is ${formatMoney(limit)}.` : ''),
      reference: (v) => (v.length > 120 ? 'Use 120 characters or fewer.' : ''),
    }),
  )
  const [submit, saving] = useSubmit(
    form.handleSubmit(async (values) => {
      const ok = await attempt(() => gateway.recordPayment(rid, order.id, { ...values, idempotency_key: idempotencyKey }), {
        toast,
        setErrors: form.setErrors,
        success: ['Payment recorded', `${formatMoney(values.amount)} for order #${order.id}`],
      })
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
      title="Record a payment"
      description={outstanding === null ? `Order #${order.id} · ${formatMoney(order.total)} total` : `Order #${order.id} · ${formatMoney(outstanding)} outstanding`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="payment-form" icon="check" loading={saving}>
            Record payment
          </Button>
        </>
      }
    >
      <form id="payment-form" className="form-grid" onSubmit={submit} noValidate>
        <Alert tone="info">Record payments you have already taken. RMS keeps the record but does not charge cards.</Alert>
        <div className="form-grid form-grid--2">
          <Field label="Amount" required error={form.errors.amount} labelAction={
            outstanding !== null && (
              <button type="button" className="text-xs" style={{ color: 'var(--color-primary)' }} onClick={() => form.set('amount', outstanding.toFixed(2))}>
                Full balance
              </button>
            )
          }>
            <Input type="number" inputMode="decimal" min="0.01" step="0.01" {...form.bind('amount')} data-autofocus />
          </Field>
          <Field label="Method" required>
            <Select {...form.bind('payment_method')} options={PAYMENT_METHODS} />
          </Field>
        </div>
        <Field label="Reference" error={form.errors.reference} hint="Terminal receipt, transfer or mobile money reference. Optional.">
          <Input {...form.bind('reference')} placeholder="e.g. TXN-482913" />
        </Field>
      </form>
    </Modal>
  )
}
