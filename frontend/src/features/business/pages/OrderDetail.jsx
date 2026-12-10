import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DataTable, DetailList, EmptyState, Icon, PageHeader, Select, StatusBadge, statusLabel, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { NEXT_STEP, ORDER_TRANSITIONS, menuItems, paymentMethodLabel, paymentSummary, paymentsFor, refundablePayments, refundsFor } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, fullName } from '../../../utils/format'
import { useI18n } from '../../../i18n/I18nProvider'
import { codeLabel } from '../../../i18n/labels'
import { RecordPaymentModal } from '../components/RecordPaymentModal'
import { RefundModal } from '../components/RefundModal'
import { rich } from '../../../i18n/rich'

const EDITABLE = ['pending', 'confirmed']

/** Change quantities, remove lines or add dishes while the order is open and unpaid. */
function ItemEditor({ order, rid }) {
  const { db, actions } = useData()
  const { t } = useI18n()
  const k = (key, vars) => t(`business.orderDetail.${key}`, vars)
  const toast = useToast()
  const [adding, setAdding] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (fn, success) => {
    setBusy(true)
    await attempt(fn, { toast, success })
    setBusy(false)
  }
  const available = menuItems(db, rid).filter((i) => i.is_available)
  return (
    <>
      <ul className="line-items">
        {order.items.map((i) => (
          <li key={i.id}>
            <span className="row" style={{ '--gap': '8px' }}>
              <span className="qty">
                <button type="button" disabled={busy} aria-label={k('oneLess', { name: i.item_name })} onClick={() => (i.quantity > 1 ? run(() => actions.updateOrderItem(order.id, i.id, i.quantity - 1)) : run(() => actions.removeOrderItem(order.id, i.id), k('removed', { name: i.item_name })))}>
                  <Icon name={i.quantity > 1 ? 'minus' : 'trash'} size={14} />
                </button>
                <span>{i.quantity}</span>
                <button type="button" disabled={busy} aria-label={k('oneMore', { name: i.item_name })} onClick={() => run(() => actions.updateOrderItem(order.id, i.id, i.quantity + 1))}>
                  <Icon name="plus" size={14} />
                </button>
              </span>
              <span>
                {i.item_name}
                <span className="text-subtle"> · {k('each', { price: formatMoney(i.unit_price) })}</span>
              </span>
            </span>
            <span className="tabular">{formatMoney(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="row" style={{ '--gap': '8px', marginTop: 12 }}>
        <Select aria-label={k('dishToAdd')} value={adding} onChange={(e) => setAdding(e.target.value)} style={{ flex: 1 }}>
          <option value="">{k('addDish')}</option>
          {available.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} · {formatMoney(i.price)}
            </option>
          ))}
        </Select>
        <Button
          variant="secondary"
          icon="plus"
          disabled={!adding || busy}
          onClick={async () => {
            const item = available.find((i) => String(i.id) === adding)
            await run(() => actions.addOrderItem(order.id, { menu_item_id: adding, quantity: 1 }), k('added', { name: item?.name ?? k('dish') }))
            setAdding('')
          }}
        >
          {t('ui.add')}
        </Button>
      </div>
    </>
  )
}

const FLOW = ['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed']

export default function OrderDetail() {
  const { orderId } = useParams()
  const { db, actions } = useData()
  const { t } = useI18n()
  const k = (key, vars) => t(`business.orderDetail.${key}`, vars)
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [refunding, setRefunding] = useState(false)

  const order = db.orders.find((o) => o.id === Number(orderId) && o.restaurant_id === rid)
  if (!order) {
    return <EmptyState icon="receipt" title={k('notFound')} body={k('notFoundBody')} action={<ButtonLink to="/app/orders" variant="secondary">{k('backToOrders')}</ButtonLink>} />
  }

  // Staff may record payments but the API only shows payment records to owners and managers.
  const seesPayments = allowed('viewPayments')
  const summary = seesPayments ? paymentSummary(db, order) : { order_total: Number(order.total), paid_total: null, outstanding_total: order.status === 'cancelled' ? 0 : Number(order.total), payment_status: null }
  const payments = paymentsFor(db, order.id)
  const refunds = refundsFor(db, order.id)
  const refundable = seesPayments ? refundablePayments(db, payments) : []
  // Items can change while the order is open and before any payment (backend rule).
  const itemsEditable = EDITABLE.includes(order.status) && !(seesPayments && payments.length)
  const table = db.tables.find((x) => x.id === order.table_id)
  const customer = db.users.find((u) => u.id === order.customer_id)
  const step = NEXT_STEP[order.status]
  const currentIndex = FLOW.indexOf(order.status)
  const history = db.audit.filter((e) => e.resource_type === 'order' && e.resource_id === String(order.id))
  // Staff move orders forward; only owners and managers may cancel (backend: can_manage_orders).
  const cancellable = allowed('manageOrders') && ORDER_TRANSITIONS[order.status].includes('cancelled')
  const recorder = (id) => fullName(db.users.find((u) => u.id === id))

  const advance = () => attempt(() => actions.transitionOrder(order.id, step.next), { toast, success: k('moved', { status: statusLabel(step.next) }) })

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: t('business.nav.orders'), to: '/app/orders' }, { label: `#${order.id}` }]}
        title={t('business.orderNumber', { id: order.id })}
        description={`${k('placed', { when: formatDateTime(order.created_at) })} · ${table ? t('business.tableNumber', { number: table.table_number }) : t('business.orders.counterTakeaway')}`}
        actions={
          <>
            {cancellable && (
              <Button variant="secondary" onClick={() => setCancelling(true)}>
                {k('cancel')}
              </Button>
            )}
            {refundable.length > 0 && (
              <Button variant="secondary" icon="refresh" onClick={() => setRefunding(true)}>
                {k('recordRefund')}
              </Button>
            )}
            {summary.outstanding_total > 0 && order.status !== 'cancelled' && (
              <Button variant="secondary" icon="card" onClick={() => setPaying(true)}>
                {k('recordPayment')}
              </Button>
            )}
            {step && (
              <Button icon="arrowRight" onClick={advance}>
                {step.label}
              </Button>
            )}
          </>
        }
      />

      <Card style={{ marginBottom: 16 }}>
        {order.status === 'cancelled' ? (
          <Alert tone="danger" title={k('cancelledTitle')}>{k('cancelledBody')}</Alert>
        ) : (
          <ol className="stepper" aria-label={k('progress')}>
            {FLOW.map((s, i) => (
              <li key={s} className={cx('stepper__step', (i < currentIndex || order.status === 'completed') && 'is-done', i === currentIndex && order.status !== 'completed' && 'is-current')} aria-current={i === currentIndex ? 'step' : undefined}>
                <span className="stepper__bar" />
                {statusLabel(s)}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <div className="dash-grid">
        <div className="stack">
          <Card title={k('items')} subtitle={t('business.items', { count: order.items.reduce((s, i) => s + i.quantity, 0) })}>
            {itemsEditable ? (
              <ItemEditor order={order} rid={rid} />
            ) : (
              <ul className="line-items">
                {order.items.map((i) => (
                  <li key={i.id}>
                    <span>
                      <span className="strong">{i.quantity}×</span> {i.item_name}
                      <span className="text-subtle"> · {k('each', { price: formatMoney(i.unit_price) })}</span>
                    </span>
                    <span className="tabular">{formatMoney(i.line_total)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="totals">
              <div>
                <span className="text-muted">{k('subtotal')}</span>
                <span className="tabular">{formatMoney(order.subtotal)}</span>
              </div>
              <div className="totals__grand">
                <span>{k('total')}</span>
                <span className="tabular">{formatMoney(order.total)}</span>
              </div>
            </div>
            {order.notes && (
              <div style={{ marginTop: 16 }}>
                <Alert tone="warning" title={k('kitchenNote')}>{order.notes}</Alert>
              </div>
            )}
          </Card>

          {seesPayments && <Card title={t('business.nav.payments')} subtitle={k('paymentsSubtitle')} flush>
            <DataTable
              caption={t('business.nav.payments')}
              rows={payments}
              empty={<EmptyState icon="card" title={k('noPayments')} body={k('noPaymentsBody')} />}
              columns={[
                { key: 'created_at', header: k('col.recorded'), primary: true, render: (p) => formatDateTime(p.created_at) },
                { key: 'payment_method', header: k('col.method'), render: (p) => paymentMethodLabel(p.payment_method) },
                { key: 'reference', header: k('col.reference'), render: (p) => <span className="mono">{p.reference || '—'}</span> },
                { key: 'by', header: k('col.by'), mobile: false, render: (p) => recorder(p.recorded_by_id) },
                { key: 'amount', header: k('col.amount'), align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
              ]}
            />
          </Card>}

          {seesPayments && refunds.length > 0 && (
            <Card title={k('refunds')} subtitle={k('refundsSubtitle')} flush>
              <DataTable
                caption={k('refunds')}
                rows={refunds}
                columns={[
                  { key: 'created_at', header: k('col.recorded'), primary: true, render: (r) => formatDateTime(r.created_at) },
                  { key: 'reason', header: k('col.reason'), render: (r) => r.reason },
                  { key: 'by', header: k('col.by'), mobile: false, render: (r) => recorder(r.recorded_by_id) },
                  { key: 'amount', header: k('col.amount'), align: 'right', render: (r) => <span className="price">−{formatMoney(r.amount)}</span> },
                ]}
              />
            </Card>
          )}
        </div>

        <div className="stack">
          <Card title={k('summary')}>
            <DetailList
              items={[
                [k('col.status'), <StatusBadge key="s" status={order.status} />],
                [k('orderTotal'), formatMoney(summary.order_total)],
                ...(seesPayments
                  ? [
                      [k('payment'), <StatusBadge key="p" status={summary.payment_status} />],
                      [k('paid'), formatMoney(summary.gross_paid_total)],
                      ...(summary.refunded_total > 0 ? [[k('refunded'), `−${formatMoney(summary.refunded_total)}`]] : []),
                      [k('outstanding'), <span key="o" className="strong" style={{ color: summary.outstanding_total > 0 ? 'var(--color-danger)' : undefined }}>{formatMoney(summary.outstanding_total)}</span>],
                    ]
                  : [[k('payment'), <span key="p" className="text-muted">{k('paymentHidden')}</span>]]),
                [k('table'), table ? t('business.tableNumber', { number: table.table_number }) : '—'],
                [k('customer'), customer ? fullName(customer) : k('walkIn')],
              ]}
            />
          </Card>
          <Card title={k('history')}>
            {history.length ? (
              history.map((e) => (
                <div key={e.id} className="list-row">
                  <div className="spacer">
                    <p className="text-sm">
                      {e.metadata?.to ? (
                        rich(k('movedTo', { status: statusLabel(e.metadata.to) }), { b: (text) => <span className="strong">{text}</span> })
                      ) : (
                        codeLabel('audit', e.action)
                      )}
                    </p>
                    <p className="list-row__meta">
                      {fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })} · {formatDateTime(e.created_at)}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">{k('historyEmpty', { when: formatDateTime(order.created_at) })}</p>
            )}
          </Card>
        </div>
      </div>

      {refunding && <RefundModal onClose={() => setRefunding(false)} order={order} payments={refundable} />}
      {paying && <RecordPaymentModal open onClose={() => setPaying(false)} order={order} outstanding={summary.outstanding_total} />}
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={() => {
          attempt(() => actions.transitionOrder(order.id, 'cancelled'), { toast, success: k('cancelledToast', { id: order.id }) })
          setCancelling(false)
        }}
        title={k('cancelTitle', { id: order.id })}
        body={summary.paid_total > 0 ? k('cancelPaid', { amount: formatMoney(summary.paid_total) }) : k('cancelBody')}
        confirmLabel={k('cancel')}
      />
    </>
  )
}
