import { useState } from 'react'
import { Alert, Button, Field, Input, Modal, Select, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { PAYMENT_METHODS } from '../../../data/selectors'
import { formatMoney } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'

/**
 * Records a payment taken outside RMS (cash, card terminal, mobile
 * money). RMS keeps the record; it does not process payments.
 */
export function RecordPaymentModal({ open, onClose, order, outstanding }) {
  const { actions } = useData()
  const { t, k } = useT('business.pay')
  const toast = useToast()
  // One idempotency key per payment attempt: a double click or a retry after a
  // network error is recognised by the API and never records the payment twice.
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())
  const [saving, setSaving] = useState(false)
  const form = useForm(
    { amount: outstanding.toFixed(2), payment_method: 'card', reference: '' },
    schema({
      reference: (v) => (v.length > 120 ? t('validation.maxLength', { count: 120 }) : ''),
      amount: (v) => (!(Number(v) > 0) ? k('amountPositive') : Number(v) > outstanding + 0.001 ? k('maxRecord', { amount: formatMoney(outstanding) }) : ''),
    }),
  )
  const submit = form.handleSubmit(async (values) => {
    if (saving) return
    setSaving(true)
    const ok = await attempt(() => actions.recordPayment(order.id, { ...values, idempotency_key: idempotencyKey }), {
      toast,
      setErrors: form.setErrors,
      success: [k('recorded'), k('forOrder', { amount: formatMoney(values.amount), id: order.id })],
    })
    setSaving(false)
    if (ok) {
      setIdempotencyKey(crypto.randomUUID())
      onClose()
    }
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={k('title')}
      description={`${t('business.orderNumber', { id: order.id })} · ${k('outstanding', { amount: formatMoney(outstanding) })}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="payment-form" icon="check" loading={saving} disabled={saving}>
            {t('business.orderDetail.recordPayment')}
          </Button>
        </>
      }
    >
      <form id="payment-form" className="form-grid" onSubmit={submit} noValidate>
        <Alert tone="info">{k('info')}</Alert>
        <div className="form-grid form-grid--2">
          <Field label={k('amount')} required error={form.errors.amount} labelAction={
            <button type="button" className="text-xs" style={{ color: 'var(--color-primary)' }} onClick={() => form.set('amount', outstanding.toFixed(2))}>
              {k('fullBalance')}
            </button>
          }>
            <Input type="number" inputMode="decimal" min="0.01" step="0.01" {...form.bind('amount')} data-autofocus />
          </Field>
          <Field label={k('method')} required>
            <Select {...form.bind('payment_method')} options={PAYMENT_METHODS} />
          </Field>
        </div>
        <Field label={k('reference')} error={form.errors.reference} hint={k('referenceHint')}>
          <Input {...form.bind('reference')} placeholder={k('referencePlaceholder')} />
        </Field>
      </form>
    </Modal>
  )
}
