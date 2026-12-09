import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Alert, Button, ButtonLink, Card, ConfirmDialog, DataTable, DetailList, EmptyState, PageHeader, QueryState, StatusBadge, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt } from '../../../data/store'
import { useGateway, useOrder, usePayments, usePaymentSummary, usePeople, useRecordHistory, useTables } from '../../../data/gateway'
import { NEXT_STEP, ORDER_TRANSITIONS, PAYMENT_METHODS } from '../../../data/selectors'
import { cx } from '../../../utils/cx'
import { formatDateTime, formatMoney, fullName, humanize, pluralize } from '../../../utils/format'
import { RecordPaymentModal } from '../components/RecordPaymentModal'

const FLOW = ['pending', 'confirmed', 'preparing', 'ready', 'served', 'completed']

export default function OrderDetail() {
  const { orderId } = useParams()
  const { rid } = useWorkspace()
  const query = useOrder(rid, Number(orderId))
  return (
    <QueryState query={query} label="this order">
      {query.data ? (
        <OrderView order={query.data} onChanged={query.reload} />
      ) : (
        <EmptyState
          icon="receipt"
          title="Order not found"
          body="It may belong to another restaurant, or your role cannot open it."
          action={<ButtonLink to="/app/orders" variant="secondary">Back to orders</ButtonLink>}
        />
      )}
    </QueryState>
  )
}

function OrderView({ order, onChanged }) {
  const gateway = useGateway()
  const { rid, allowed } = useWorkspace()
  const toast = useToast()
  const [paying, setPaying] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  // Payment records, the payment summary and history are for owners and managers in the API.
  const leader = allowed('viewPayments')

  const summaryQuery = usePaymentSummary(rid, order, { enabled: leader })
  const paymentsQuery = usePayments(rid, order.id, { enabled: leader })
  const historyQuery = useRecordHistory(rid, 'order', order.id, { enabled: allowed('viewAudit') })
  const people = usePeople(rid, { enabled: allowed('viewMembers') })
  const summary = summaryQuery.data
  const payments = paymentsQuery.data ?? []
  const table = (useTables(rid).data ?? []).find((t) => t.id === order.table_id)
  const step = NEXT_STEP[order.status]
  const currentIndex = FLOW.indexOf(order.status)
  const history = historyQuery.data ?? []
  // Staff move orders forward; only owners and managers may cancel (backend: can_manage_orders),
  // and the API refuses to cancel an order with recorded payments.
  const cancellable = allowed('manageOrders') && ORDER_TRANSITIONS[order.status].includes('cancelled') && summary?.paid_total === 0
  // Staff cannot read the balance; they may still record a payment and the API caps it.
  const payable = order.status !== 'cancelled' && (summary ? summary.outstanding_total > 0 : !leader)

  const refresh = () => {
    onChanged()
    summaryQuery.reload()
    paymentsQuery.reload()
    historyQuery.reload()
  }

  const advance = async () => {
    if (await attempt(() => gateway.transitionOrder(rid, order.id, step.next), { toast, success: `Order moved to ${step.next}` })) refresh()
  }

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
            {payable && (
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

          {leader && (
          <Card title="Payments" subtitle="Internal payment records for this order" flush>
            <DataTable
              caption="Payments"
              rows={payments}
              loading={paymentsQuery.loading && !paymentsQuery.data}
              empty={
                paymentsQuery.error ? (
                  <EmptyState icon="alert" title="Payments could not be loaded" body={paymentsQuery.error.message} action={<Button variant="secondary" size="sm" onClick={paymentsQuery.reload}>Try again</Button>} />
                ) : (
                  <EmptyState icon="card" title="No payments recorded" body="Record a payment once the guest has paid." />
                )
              }
              columns={[
                { key: 'created_at', header: 'Recorded', primary: true, render: (p) => formatDateTime(p.created_at) },
                { key: 'payment_method', header: 'Method', render: (p) => PAYMENT_METHODS.find((m) => m.value === p.payment_method)?.label },
                { key: 'reference', header: 'Reference', render: (p) => <span className="mono">{p.reference || '—'}</span> },
                { key: 'by', header: 'By', mobile: false, render: (p) => people(p.recorded_by_id) },
                { key: 'amount', header: 'Amount', align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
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
                ['Order total', formatMoney(order.total)],
                ...(summary
                  ? [
                      ['Payment', <StatusBadge key="p" status={summary.payment_status} />],
                      ['Paid', formatMoney(summary.paid_total)],
                      ['Outstanding', <span key="o" className="strong" style={{ color: summary.outstanding_total > 0 ? 'var(--color-danger)' : undefined }}>{formatMoney(summary.outstanding_total)}</span>],
                    ]
                  : [['Payment', <span key="p" className="text-subtle">{leader ? (summaryQuery.error ? 'Could not load' : 'Loading…') : 'Visible to owners and managers'}</span>]]),
                ['Table', table ? `Table ${table.table_number}` : '—'],
                // The API exposes only the customer's user ID; orders taken by staff have none.
                ['Customer', order.customer_id ? people(order.customer_id) : 'Walk-in guest'],
              ]}
            />
          </Card>
          {allowed('viewAudit') && (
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
          )}
        </div>
      </div>

      {paying && (
        <RecordPaymentModal open onClose={() => setPaying(false)} onRecorded={refresh} rid={rid} order={order} outstanding={summary ? summary.outstanding_total : null} />
      )}
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        onConfirm={async () => {
          setCancelling(false)
          if (await attempt(() => gateway.transitionOrder(rid, order.id, 'cancelled'), { toast, success: `Order #${order.id} cancelled` })) refresh()
        }}
        title={`Cancel order #${order.id}?`}
        body="The kitchen stops work on this order. This cannot be undone."
        confirmLabel="Cancel order"
      />
    </>
  )
}
