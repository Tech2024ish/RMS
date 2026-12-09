import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DataTable, DetailList, EmptyState, PageHeader, StatusBadge, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { NEXT_STEP, ORDER_TRANSITIONS, PAYMENT_METHODS, paymentSummary, paymentsFor } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, fullName, humanize, pluralize } from '../../../utils/format'
import { RecordPaymentModal } from '../components/RecordPaymentModal'

const FLOW = ['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed']

export default function OrderDetail() {
  const { orderId } = useParams()
  const { db, actions } = useData()
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)

  const order = db.orders.find((o) => o.id === Number(orderId) && o.restaurant_id === rid)
  if (!order) {
    return <EmptyState icon="receipt" title="Order not found" body="It may belong to another restaurant." action={<ButtonLink to="/app/orders" variant="secondary">Back to orders</ButtonLink>} />
  }

  // Staff may record payments but the API only shows payment records to owners and managers.
  const seesPayments = allowed('viewPayments')
  const summary = seesPayments ? paymentSummary(db, order) : { order_total: Number(order.total), paid_total: null, outstanding_total: order.status === 'cancelled' ? 0 : Number(order.total), payment_status: null }
  const payments = paymentsFor(db, order.id)
  const table = db.tables.find((t) => t.id === order.table_id)
  const customer = db.users.find((u) => u.id === order.customer_id)
  const step = NEXT_STEP[order.status]
  const currentIndex = FLOW.indexOf(order.status)
  const history = db.audit.filter((e) => e.resource_type === 'order' && e.resource_id === String(order.id))
  // Staff move orders forward; only owners and managers may cancel (backend: can_manage_orders).
  const cancellable = allowed('manageOrders') && ORDER_TRANSITIONS[order.status].includes('cancelled')
  const recorder = (id) => fullName(db.users.find((u) => u.id === id))

  const advance = () => attempt(() => actions.transitionOrder(order.id, step.next), { toast, success: `Order moved to ${step.next}` })

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'Orders', to: '/app/orders' }, { label: `#${order.id}` }]}
        title={`Order #${order.id}`}
        description={`Placed ${formatDateTime(order.created_at)} · ${table ? `Table ${table.table_number}` : 'Counter / takeaway'}`}
        actions={
          <>
            {cancellable && (
              <Button variant="secondary" onClick={() => setCancelling(true)}>
                Cancel order
              </Button>
            )}
            {summary.outstanding_total > 0 && order.status !== 'cancelled' && (
              <Button variant="secondary" icon="card" onClick={() => setPaying(true)}>
                Record payment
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
          <Alert tone="danger" title="This order was cancelled">No further changes or payments can be made.</Alert>
        ) : (
          <ol className="stepper" aria-label="Order progress">
            {FLOW.map((s, i) => (
              <li key={s} className={cx('stepper__step', (i < currentIndex || order.status === 'completed') && 'is-done', i === currentIndex && order.status !== 'completed' && 'is-current')} aria-current={i === currentIndex ? 'step' : undefined}>
                <span className="stepper__bar" />
                {humanize(s)}
              </li>
            ))}
          </ol>
        )}
      </Card>

      <div className="dash-grid">
        <div className="stack">
          <Card title="Items" subtitle={pluralize(order.items.reduce((s, i) => s + i.quantity, 0), 'item')}>
            <ul className="line-items">
              {order.items.map((i) => (
                <li key={i.id}>
                  <span>
                    <span className="strong">{i.quantity}×</span> {i.item_name}
                    <span className="text-subtle"> · {formatMoney(i.unit_price)} each</span>
                  </span>
                  <span className="tabular">{formatMoney(i.line_total)}</span>
                </li>
              ))}
            </ul>
            <div className="totals">
              <div>
                <span className="text-muted">Subtotal</span>
                <span className="tabular">{formatMoney(order.subtotal)}</span>
              </div>
              <div className="totals__grand">
                <span>Total</span>
                <span className="tabular">{formatMoney(order.total)}</span>
              </div>
            </div>
            {order.notes && (
              <div style={{ marginTop: 16 }}>
                <Alert tone="warning" title="Kitchen note">{order.notes}</Alert>
              </div>
            )}
          </Card>

          {seesPayments && <Card title="Payments" subtitle="Internal payment records for this order" flush>
            <DataTable
              caption="Payments"
              rows={payments}
              empty={<EmptyState icon="card" title="No payments recorded" body="Record a payment once the guest has paid." />}
              columns={[
                { key: 'created_at', header: 'Recorded', primary: true, render: (p) => formatDateTime(p.created_at) },
                { key: 'payment_method', header: 'Method', render: (p) => PAYMENT_METHODS.find((m) => m.value === p.payment_method)?.label },
                { key: 'reference', header: 'Reference', render: (p) => <span className="mono">{p.reference || '—'}</span> },
                { key: 'by', header: 'By', mobile: false, render: (p) => recorder(p.recorded_by_id) },
                { key: 'amount', header: 'Amount', align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
              ]}
            />
          </Card>}
        </div>

        <div className="stack">
          <Card title="Summary">
            <DetailList
              items={[
                ['Status', <StatusBadge key="s" status={order.status} />],
                ['Order total', formatMoney(summary.order_total)],
                ...(seesPayments
                  ? [
                      ['Payment', <StatusBadge key="p" status={summary.payment_status} />],
                      ['Paid', formatMoney(summary.paid_total)],
                      ['Outstanding', <span key="o" className="strong" style={{ color: summary.outstanding_total > 0 ? 'var(--color-danger)' : undefined }}>{formatMoney(summary.outstanding_total)}</span>],
                    ]
                  : [['Payment', <span key="p" className="text-muted">Visible to owners and managers</span>]]),
                ['Table', table ? `Table ${table.table_number}` : '—'],
                ['Customer', customer ? fullName(customer) : 'Walk-in guest'],
              ]}
            />
          </Card>
          <Card title="History">
            {history.length ? (
              history.map((e) => (
                <div key={e.id} className="list-row">
                  <div className="spacer">
                    <p className="text-sm">
                      {e.metadata?.to ? (
                        <>
                          Moved to <span className="strong">{e.metadata.to}</span>
                        </>
                      ) : (
                        humanize(e.action)
                      )}
                    </p>
                    <p className="list-row__meta">
                      {fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })} · {formatDateTime(e.created_at)}
                    </p>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted">Created {formatDateTime(order.created_at)}. Status changes made from now on appear here.</p>
            )}
          </Card>
        </div>
      </div>

      {paying && <RecordPaymentModal open onClose={() => setPaying(false)} order={order} outstanding={summary.outstanding_total} />}
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={() => {
          attempt(() => actions.transitionOrder(order.id, 'cancelled'), { toast, success: `Order #${order.id} cancelled` })
          setCancelling(false)
        }}
        title={`Cancel order #${order.id}?`}
        body={summary.paid_total > 0 ? `${formatMoney(summary.paid_total)} has already been recorded for this order. Cancelling does not refund it. Settle refunds separately.` : 'The kitchen stops work on this order. This cannot be undone.'}
        confirmLabel="Cancel order"
      />
    </>
  )
}
