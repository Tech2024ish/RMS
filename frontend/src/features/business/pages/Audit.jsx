import { useState } from 'react'
import { Avatar, Button, Card, DataTable, DetailList, Drawer, Input, PageHeader, Pagination, QueryState, Select, usePagination } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { useAuditEvents, useTeam } from '../../../data/gateway'
import { API_MODE } from '../../../api/config'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatRelative, fullName, humanize, today } from '../../../utils/format'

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

/** Sign-in and password events are global in the API and never part of a restaurant's trail. */
const GLOBAL_ACTIONS = ['login', 'logout', 'password_changed']
const FILTER_ACTIONS = API_MODE ? AUDIT_ACTIONS.filter((a) => !GLOBAL_ACTIONS.includes(a)) : AUDIT_ACTIONS

export function describe(e) {
  const m = e.metadata ?? {}
  switch (e.action) {
    case 'order_status_changed':
      return `Order #${m.order_id ?? e.resource_id}: ${m.from} → ${m.to}`
    case 'order_cancelled':
      return `Cancelled order #${e.resource_id}`
    case 'payment_recorded':
      return `Recorded ${m.amount} by ${humanize(m.payment_method ?? '')} for order #${m.order_id}`
    case 'membership_created':
      return `Added ${m.email} as ${m.role}`
    case 'membership_role_changed':
      return `Changed role ${m.from} → ${m.to}`
    case 'inventory_movement_recorded':
      return `${m.item}: ${m.delta}`
    case 'login':
      return m.ip_address ? `Signed in from ${m.ip_address}` : 'Signed in'
    default:
      return `${humanize(e.resource_type)} #${e.resource_id}`
  }
}

export default function Audit() {
  const { rid, restaurant, can } = useWorkspace()
  const [action, setAction] = useState('')
  const [actor, setActor] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [selected, setSelected] = useState(null)

  const query = useAuditEvents(rid, { action, actor, from, to })
  const events = query.data ?? []
  const pager = usePagination(events, 15)
  const actors = (useTeam(restaurant, { includeOwner: can('owner') }).data ?? []).map((m) => ({ ...m.user, id: m.user_id }))
  const event = selected && events.find((e) => e.id === selected)
  const name = (e) => fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })

  return (
    <>
      <PageHeader
        title="Audit history"
        description="A permanent, read-only record of sensitive actions in this restaurant."
        actions={
          <Button
            variant="secondary"
            icon="download"
            onClick={() => downloadCsv(events.map((e) => ({ id: e.id, timestamp: e.created_at, actor: e.actor_email, action: e.action, resource_type: e.resource_type, resource_id: e.resource_id, details: describe(e) })), `${restaurant.name}-audit`)}
          >
            Export CSV
          </Button>
        }
      />
      <Card flush>
        <div className="toolbar">
          <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Action" style={{ width: 220 }}>
            <option value="">All actions</option>
            {FILTER_ACTIONS.map((a) => (
              <option key={a} value={a}>
                {humanize(a)}
              </option>
            ))}
          </Select>
          <Select value={actor} onChange={(e) => setActor(e.target.value)} aria-label="User" style={{ width: 200 }}>
            <option value="">Everyone</option>
            {actors.map((u) => (
              <option key={u.id} value={u.id}>
                {fullName(u)}
              </option>
            ))}
          </Select>
          <Input type="date" aria-label="From date" value={from} max={to || today()} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} />
          <Input type="date" aria-label="To date" value={to} min={from} max={today()} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} />
          {(action || actor || from || to) && (
            <Button variant="ghost" size="sm" onClick={() => [setAction(''), setActor(''), setFrom(''), setTo('')]}>
              Clear filters
            </Button>
          )}
        </div>
        <QueryState query={query} label="audit history">
        <DataTable
          caption="Audit events"
          rows={pager.slice}
          onRowClick={(e) => setSelected(e.id)}
          columns={[
            { key: 'created_at', header: 'Timestamp', render: (e) => <span title={formatDateTime(e.created_at)}>{formatDateTime(e.created_at)}</span> },
            {
              key: 'actor',
              header: 'User',
              primary: true,
              render: (e) => (
                <span className="row">
                  <Avatar name={name(e)} size={28} />
                  <span className="strong">{name(e)}</span>
                </span>
              ),
            },
            { key: 'action', header: 'Action', render: (e) => humanize(e.action) },
            { key: 'record', header: 'Related record', render: (e) => <span className="mono">{e.resource_type}:{e.resource_id}</span> },
            { key: 'details', header: 'Details', mobile: false, render: (e) => <span className="text-muted">{describe(e)}</span> },
          ]}
        />
        <Pagination {...pager} />
        </QueryState>
      </Card>
      <Drawer open={Boolean(event)} onClose={() => setSelected(null)} title={event ? humanize(event.action) : ''} description={event ? formatRelative(event.created_at) : ''}>
        {event && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <DetailList
              items={[
                ['Event ID', <span key="i" className="mono">{event.id}</span>],
                ['User', name(event)],
                ['Email', event.actor_email ?? '—'],
                ['Timestamp', formatDateTime(event.created_at)],
                ['Record type', humanize(event.resource_type)],
                ['Record ID', <span key="r" className="mono">{event.resource_id}</span>],
              ]}
            />
            <div>
              <p className="field__label" style={{ marginBottom: 6 }}>Summary</p>
              <p className="text-sm">{describe(event)}</p>
            </div>
            <div>
              <p className="field__label" style={{ marginBottom: 6 }}>Metadata</p>
              <pre className="audit-meta">{JSON.stringify(event.metadata, null, 2)}</pre>
            </div>
          </div>
        )}
      </Drawer>
    </>
  )
}
