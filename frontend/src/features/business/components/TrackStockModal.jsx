import { Button, Field, Input, Modal, Select, schema, useForm, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { INVENTORY_UNITS } from '../../../data/selectors'
import { useT } from '../../../i18n/I18nProvider'

/** Track a product sold as it is bought (a bottle, a can) as a stock item of the same name. */
export function TrackStockModal({ dish, onClose }) {
  const { actions } = useData()
  const { t, k } = useT('business.menu')
  const toast = useToast()
  const form = useForm(
    { unit: 'each', quantity: '', reorder_level: '' },
    schema({
      quantity: (v) => (v !== '' && !(Number(v) >= 0) ? k('zeroOrMore') : ''),
      reorder_level: (v) => (v !== '' && !(Number(v) >= 0) ? k('zeroOrMore') : ''),
    }),
  )
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.trackItemInStock(dish.id, values), {
      toast,
      setErrors: form.setErrors,
      success: [k('trackedTitle', { name: dish.name }), k('trackedBody')],
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open
      onClose={onClose}
      title={k('trackTitle', { name: dish.name })}
      description={k('trackDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="track-form" icon="package">
            {k('track')}
          </Button>
        </>
      }
    >
      <form id="track-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label={k('f.unit')} error={form.errors.unit}>
          <Select {...form.bind('unit')} options={INVENTORY_UNITS} />
        </Field>
        <div className="form-grid form-grid--2">
          <Field label={k('f.openingStock')} hint={k('openingHint')} error={form.errors.quantity}>
            <Input type="number" inputMode="decimal" min="0" step="0.001" {...form.bind('quantity')} placeholder="0" data-autofocus />
          </Field>
          <Field label={k('f.reorder')} hint={k('reorderHint')} error={form.errors.reorder_level}>
            <Input type="number" inputMode="decimal" min="0" step="0.001" {...form.bind('reorder_level')} />
          </Field>
        </div>
        {form.errors.name && <p className="field__error">{form.errors.name}</p>}
      </form>
    </Modal>
  )
}
