import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DataTable, DetailList, EmptyState, Icon, PageHeader, Select, StatusBadge, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { NEXT_STEP, ORDER_TRANSITIONS, PAYMENT_METHODS, menuItems, paymentSummary, paymentsFor, refundablePayments, refundsFor } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, fullName, humanize, pluralize } from '../../../utils/format'
import { RecordPaymentModal } from '../components/RecordPaymentModal'
import { RefundModal } from '../components/RefundModal'

const EDITABLE = ['pending', 'confirmed']

/** Change quantities, remove lines or add dishes while the order is open and unpaid. */
function ItemEditor({ order, rid }) {
  const { db, actions } = useData()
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
                <button type="button" disabled={busy} aria-label={`One less ${i.item_name}`} onClick={() => (i.quantity > 1 ? run(() => actions.updateOrderItem(order.id, i.id, i.quantity - 1)) : run(() => actions.removeOrderItem(order.id, i.id), `${i.item_name} removed`))}>
                  <Icon name={i.quantity > 1 ? 'minus' : 'trash'} size={14} />
                </button>
                <span>{i.quantity}</span>
                <button type="button" disabled={busy} aria-label={`One more ${i.item_name}`} onClick={() => run(() => actions.updateOrderItem(order.id, i.id, i.quantity + 1))}>
                  <Icon name="plus" size={14} />
                </button>
              </span>
              <span>
                {i.item_name}
                <span className="text-subtle"> · {formatMoney(i.unit_price)} each</span>
              </span>
            </span>
            <span className="tabular">{formatMoney(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="row" style={{ '--gap': '8px', marginTop: 12 }}>
        <Select aria-label="Dish to add" value={adding} onChange={(e) => setAdding(e.target.value)} style={{ flex: 1 }}>
          <option value="">Add a dish…</option>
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
            await run(() => actions.addOrderItem(order.id, { menu_item_id: adding, quantity: 1 }), `${item?.name ?? 'Dish'} added`)
            setAdding('')
          }}
        >
          Add
        </Button>
      </div>
    </>
  )
}

const FLOW = ['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed']

export default function OrderDetail() {
  const { orderId } = useParams()
  const { db, actions } = useData()
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [refunding, setRefunding] = useState(false)

  const order = db.orders.find((o) => o.id === Number(orderId) && o.restaurant_id === rid)
  if (!order) {
    return <EmptyState icon="receipt" title="Order not found" body="It may belong to another restaurant." action={<ButtonLink to="/app/orders" variant="secondary">Back to orders</ButtonLink>} />
  }

  // Staff may record payments but the API only shows payment records to owners and managers.
  const seesPayments = allowed('viewPayments')
  const summary = seesPayments ? paymentSummary(db, order) : { order_total: Number(order.total), paid_total: null, outstanding_total: order.status === 'cancelled' ? 0 : Number(order.total), payment_status: null }
  const payments = paymentsFor(db, order.id)
  const refunds = refundsFor(db, order.id)
  const refundable = seesPayments ? refundablePayments(db, payments) : []
  // Items can change while the order is open and before any payment (backend rule).
  const itemsEditable = EDITABLE.includes(order.status) && !(seesPayments && payments.length)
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
            {refundable.length > 0 && (
              <Button variant="secondary" icon="refresh" onClick={() => setRefunding(true)}>
                Record refund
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
            {itemsEditable ? (
              <ItemEditor order={order} rid={rid} />
            ) : (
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
            )}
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

          {seesPayments && refunds.length > 0 && (
            <Card title="Refunds" subtitle="Money given back to the guest" flush>
              <DataTable
                caption="Refunds"
                rows={refunds}
                columns={[
                  { key: 'created_at', header: 'Recorded', primary: true, render: (r) => formatDateTime(r.created_at) },
                  { key: 'reason', header: 'Reason', render: (r) => r.reason },
                  { key: 'by', header: 'By', mobile: false, render: (r) => recorder(r.recorded_by_id) },
                  { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className="price">−{formatMoney(r.amount)}</span> },
                ]}
              />
            </Card>
          )}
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
                      ['Paid', formatMoney(summary.gross_paid_total)],
                      ...(summary.refunded_total > 0 ? [['Refunded', `−${formatMoney(summary.refunded_total)}`]] : []),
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

      {refunding && <RefundModal onClose={() => setRefunding(false)} order={order} payments={refundable} />}
      {paying && <RecordPaymentModal open onClose={() => setPaying(false)} order={order} outstanding={summary.outstanding_total} />}
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={() => {
          attempt(() => actions.transitionOrder(order.id, 'cancelled'), { toast, success: `Order #${order.id} cancelled` })
          setCancelling(false)
        }}
        title={`Cancel order #${order.id}?`}
        body={summary.paid_total > 0 ? `${formatMoney(summary.paid_total)} has been paid for this order. Record a refund for it first; an order holding money cannot be cancelled.` : 'The kitchen stops work on this order. This cannot be undone.'}
        confirmLabel="Cancel order"
      />
    </>
  )
}
