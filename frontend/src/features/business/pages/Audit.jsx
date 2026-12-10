import { useMemo, useState } from 'react'
import { Avatar, Button, Card, DataTable, DetailList, Drawer, Input, PageHeader, Pagination, Select, usePagination } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { useData } from '../../../data/store'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatRelative, fullName, today } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { translate } from '../../../i18n/runtime'
import { codeLabel } from '../../../i18n/labels'
import { statusLabel } from '../../../components/ui'
import { paymentMethodLabel } from '../../../data/selectors'

export const AUDIT_ACTIONS = [
  'login',
  'logout',
  'password_changed',
  'membership_created',
  'membership_role_changed',
  'membership_removed',
  'reservation_created',
  'reservation_updated',
  'reservation_cancelled',
  'order_created',
  'order_status_changed',
  'order_cancelled',
  'payment_recorded',
  'inventory_item_created',
  'inventory_item_updated',
  'inventory_item_archived',
  'inventory_movement_recorded',
]

/** One-line, translated summary of an audit event. */
export function describe(e) {
  const m = e.metadata ?? {}
  const d = (key, vars) => translate(`business.audit.describe.${key}`, vars)
  switch (e.action) {
    case 'order_status_changed':
      return d('statusChanged', { id: m.order_id ?? e.resource_id, from: statusLabel(m.from), to: statusLabel(m.to) })
    case 'order_cancelled':
      return d('orderCancelled', { id: e.resource_id })
    case 'payment_recorded':
      return d('paymentRecorded', { amount: m.amount, method: paymentMethodLabel(m.payment_method ?? ''), id: m.order_id })
    case 'membership_created':
      return d('memberAdded', { email: m.email, role: statusLabel(m.role) })
    case 'membership_role_changed':
      return d('roleChanged', { from: statusLabel(m.from), to: statusLabel(m.to) })
    case 'inventory_movement_recorded':
      return `${m.item}: ${m.delta}`
    case 'login':
      return m.ip_address ? d('signedInFrom', { ip: m.ip_address }) : codeLabel('audit', 'login')
    default:
      return `${codeLabel('resource', e.resource_type)} #${e.resource_id}`
  }
}

export default function Audit() {
  const { db, version } = useData()
  const { t, k } = useT('business.audit')
  const { rid, restaurant } = useWorkspace()
  const [action, setAction] = useState('')
  const [actor, setActor] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState(null)

  const memberIds = useMemo(() => new Set(db.memberships.filter((m) => m.restaurant_id === rid).map((m) => m.user_id)), [db, version, rid]) // eslint-disable-line react-hooks/exhaustive-deps
  const events = db.audit.filter(
    (e) =>
      (e.restaurant_id === rid || (e.restaurant_id === null && memberIds.has(e.actor_id))) &&
      (!action || e.action === action) &&
      (!actor || e.actor_id === Number(actor)) &&
      (!from || e.created_at.slice(0, 10) >= from) &&
      (!to || e.created_at.slice(0, 10) <= to),
  )
  const pager = usePagination(events, 15)
  const actors = db.users.filter((u) => memberIds.has(u.id))
  const event = selected && events.find((e) => e.id === selected)
  const name = (e) => fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })

  return (
    <>
      <PageHeader
        title={k('title')}
        description={k('description')}
        actions={
          <Button
            variant="secondary"
            icon="download"
            onClick={() => downloadCsv(events.map((e) => ({ id: e.id, timestamp: e.created_at, actor: e.actor_email, action: e.action, resource_type: e.resource_type, resource_id: e.resource_id, details: describe(e) })), `${restaurant.name}-audit`)}
          >
            {t('business.payments.exportCsv')}
          </Button>
        }
      />
      <Card flush>
        <div className="toolbar">
          <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label={k('col.action')} style={{ width: 220 }}>
            <option value="">{k('allActions')}</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {codeLabel('audit', a)}
              </option>
            ))}
          </Select>
          <Select value={actor} onChange={(e) => setActor(e.target.value)} aria-label={k('col.user')} style={{ width: 200 }}>
            <option value="">{k('everyone')}</option>
            {actors.map((u) => (
              <option key={u.id} value={u.id}>
                {fullName(u)}
              </option>
            ))}
          </Select>
          <Input type="date" aria-label={k('fromDate')} value={from} max={to || today()} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} />
          <Input type="date" aria-label={k('toDate')} value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} />
          {(action || actor || from || to) && (
            <Button variant="ghost" size="sm" onClick={() => [setAction(''), setActor(''), setFrom(''), setTo('')]}>
              {k('clearFilters')}
            </Button>
          )}
        </div>
        <DataTable
          caption={k('events')}
          rows={pager.slice}
          onRowClick={(e) => setSelected(e.id)}
          columns={[
            { key: 'created_at', header: k('col.timestamp'), render: (e) => <span title={formatDateTime(e.created_at)}>{formatDateTime(e.created_at)}</span> },
            {
              key: 'actor',
              header: k('col.user'),
              primary: true,
              render: (e) => (
                <span className="row">
                  <Avatar name={name(e)} size={28} />
                  <span className="strong">{name(e)}</span>
                </span>
              ),
            },
            { key: 'action', header: k('col.action'), render: (e) => codeLabel('audit', e.action) },
            { key: 'record', header: k('col.record'), render: (e) => <span className="mono">{e.resource_type}:{e.resource_id}</span> },
            { key: 'details', header: k('col.details'), mobile: false, render: (e) => <span className="text-muted">{describe(e)}</span> },
          ]}
        />
        <Pagination {...pager} />
      </Card>
      <Drawer open={Boolean(event)} onClose={() => setSelected(null)} title={event ? codeLabel('audit', event.action) : ''} description={event ? formatRelative(event.created_at) : ''}>
        {event && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <DetailList
              items={[
                [k('eventId'), <span key="i" className="mono">{event.id}</span>],
                [k('col.user'), name(event)],
                [t('auth.fields.email'), event.actor_email ?? '—'],
                [k('col.timestamp'), formatDateTime(event.created_at)],
                [k('recordType'), codeLabel('resource', event.resource_type)],
                [k('recordId'), <span key="r" className="mono">{event.resource_id}</span>],
              ]}
            />
            <div>
              <p className="field__label" style={{ marginBottom: 6 }}>{k('summary')}</p>
              <p className="text-sm">{describe(event)}</p>
            </div>
            <div>
              <p className="field__label" style={{ marginBottom: 6 }}>{k('metadata')}</p>
              <pre className="audit-meta">{JSON.stringify(event.metadata, null, 2)}</pre>
            </div>
          </div>
        )}
      </Drawer>
    </>
  )
}
