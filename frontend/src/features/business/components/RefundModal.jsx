import { useState } from 'react'
import { Alert, Button, Field, Input, Modal, Select, Textarea, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { paymentMethodLabel } from '../../../data/selectors'
import { formatDateTime, formatMoney } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'

/**
 * Records money given back to a guest against one payment. Like payments,
 * refunds are records of money moved outside RMS and cannot be edited.
 */
export function RefundModal({ onClose, order, payments }) {
  const { actions } = useData()
  const { t, k } = useT('business.pay')
  const toast = useToast()
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [saving, setSaving] = useState(false)
  const first = payments[0]
  const form = useForm({ payment_id: String(first.id), amount: first.remaining.toFixed(2), reason: '' }, (values) => {
    const payment = payments.find((p) => String(p.id) === values.payment_id)
    return schema({
      amount: (v) => (!(Number(v) > 0) ? k('amountPositive') : payment && Number(v) > payment.remaining + 0.001 ? k('maxRefund', { amount: formatMoney(payment.remaining) }) : ''),
      reason: (v) => (!v.trim() ? k('reasonRequired') : ''),
    })(values)
  })
  const selected = payments.find((p) => String(p.id) === form.values.payment_id)
  const submit = form.handleSubmit(async (values) => {
    if (saving) return
    setSaving(true)
    const ok = await attempt(() => actions.recordRefund(order.id, { ...values, reason: values.reason.trim(), idempotency_key: idempotencyKey }), {
      toast,
      setErrors: form.setErrors,
      success: [k('refundRecorded'), k('forOrder', { amount: formatMoney(values.amount), id: order.id })],
    })
    setSaving(false)
    if (ok) {
      setIdempotencyKey(crypto.randomUUID())
      onClose()
    }
  })
  const label = (p) => `${formatDateTime(p.created_at)} · ${paymentMethodLabel(p.payment_method)} · ${k('refundable', { amount: formatMoney(p.remaining) })}`
  return (
    <Modal
      open
      onClose={onClose}
      title={k('refundTitle')}
      description={t('business.orderNumber', { id: order.id })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="refund-form" variant="destructive" loading={saving} disabled={saving}>
            {t('business.orderDetail.recordRefund')}
          </Button>
        </>
      }
    >
      <form id="refund-form" className="form-grid" onSubmit={submit} noValidate>
        <Alert tone="info">{k('refundInfo')}</Alert>
        {form.errors.detail && <Alert tone="danger">{form.errors.detail}</Alert>}
        <Field label={k('payment')} required error={form.errors.payment_id}>
          <Select
            value={form.values.payment_id}
            onChange={(e) => {
              const p = payments.find((x) => String(x.id) === e.target.value)
              form.set('payment_id', e.target.value)
              if (p) form.set('amount', p.remaining.toFixed(2))
            }}
          >
            {payments.map((p) => (
              <option key={p.id} value={p.id}>
                {label(p)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label={k('amount')}
          required
          error={form.errors.amount}
          labelAction={
            selected && (
              <button type="button" className="text-xs" style={{ color: 'var(--color-primary)' }} onClick={() => form.set('amount', selected.remaining.toFixed(2))}>
                {k('fullAmount')}
              </button>
            )
          }
        >
          <Input type="number" inputMode="decimal" min="0.01" step="0.01" {...form.bind('amount')} />
        </Field>
        <Field label={k('reason')} required error={form.errors.reason}>
          <Textarea rows={2} maxLength={500} {...form.bind('reason')} placeholder={k('reasonPlaceholder')} />
        </Field>
      </form>
    </Modal>
  )
}
