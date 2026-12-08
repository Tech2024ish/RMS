import { useState } from 'react'
import {
  Alert,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  Drawer,
  Icon,
  PageHeader,
  Pagination,
  ProgressBar,
  SegmentedControl,
  Select,
  StatCard,
  StatusBadge,
  usePagination,
  useToast,
} from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatRelative, fullName, humanize } from '../../../utils/format'
import { AUDIT_ACTIONS, describe } from '../../business/pages/Audit'

export function AuditLogs() {
  const { db } = useData()
  const [action, setAction] = useState('')
  const [scope, setScope] = useState('all')
  const [selected, setSelected] = useState(null)
  const events = db.audit.filter((e) => (!action || e.action === action) && (scope === 'all' || (scope === 'auth' ? e.restaurant_id === null : e.restaurant_id !== null)))
  const pager = usePagination(events, 20)
  const event = selected && events.find((e) => e.id === selected)
  const name = (e) => fullName({ first_name: e.actor_first_name, last_name: e.actor_last_name, email: e.actor_email })
  return (
    <>
      <PageHeader
        title="Audit logs"
        description="Every sensitive action on the platform. Read-only and retained permanently."
        actions={<Button variant="secondary" icon="download" onClick={() => downloadCsv(events.map((e) => ({ id: e.id, timestamp: e.created_at, actor: e.actor_email, restaurant: db.restaurants.find((r) => r.id === e.restaurant_id)?.name ?? '', action: e.action, record: `${e.resource_type}:${e.resource_id}` })), 'platform-audit-log')}>Export CSV</Button>}
      />
      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label="Scope"
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: 'All events' },
              { value: 'auth', label: 'Account & sign-in' },
              { value: 'restaurant', label: 'Restaurant activity' },
            ]}
          />
          <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label="Action" style={{ width: 230 }}>
            <option value="">All actions</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>{humanize(a)}</option>
            ))}
          </Select>
        </div>
        <DataTable
          caption="Audit log"
          rows={pager.slice}
          onRowClick={(e) => setSelected(e.id)}
          columns={[
            { key: 'at', header: 'Timestamp', render: (e) => formatDateTime(e.created_at) },
            { key: 'actor', header: 'User', primary: true, render: (e) => <span className="strong">{name(e)}</span> },
            { key: 'restaurant', header: 'Restaurant', render: (e) => db.restaurants.find((r) => r.id === e.restaurant_id)?.name ?? <span className="text-subtle">Platform</span> },
            { key: 'action', header: 'Action', render: (e) => humanize(e.action) },
            { key: 'record', header: 'Record', mobile: false, render: (e) => <span className="mono">{e.resource_type}:{e.resource_id}</span> },
          ]}
        />
        <Pagination {...pager} />
      </Card>
      <Drawer open={Boolean(event)} onClose={() => setSelected(null)} title={event ? humanize(event.action) : ''} description={event ? formatDateTime(event.created_at) : ''}>
        {event && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <DetailList items={[['User', name(event)], ['Email', event.actor_email ?? '—'], ['Restaurant', db.restaurants.find((r) => r.id === event.restaurant_id)?.name ?? 'Platform'], ['Record', `${event.resource_type}:${event.resource_id}`]]} />
            <p className="text-sm">{describe(event)}</p>
            <pre className="audit-meta">{JSON.stringify(event.metadata, null, 2)}</pre>
          </div>
        )}
      </Drawer>
    </>
  )
}

const KIND_LABELS = {
  failed_login_burst: 'Failed sign-in burst',
  new_admin_device: 'New administrator device',
  role_escalation: 'Role escalation',
  token_reuse: 'Revoked token reuse',
  export_volume: 'Unusual export volume',
}

export function SecurityEvents() {
  const { db, actions } = useData()
  const toast = useToast()
  const [filter, setFilter] = useState('open')
  const [resolving, setResolving] = useState(null)
  const events = db.security.filter((e) => filter === 'all' || (filter === 'open' ? !e.resolved : e.resolved)).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const open = db.security.filter((e) => !e.resolved)
  return (
    <>
      <PageHeader title="Security events" description="Suspicious activity detected across the platform." />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Open events" icon="alert" value={open.length} />
        <StatCard label="High severity" icon="shield" value={open.filter((e) => e.severity === 'high').length} />
        <StatCard label="Failed sign-in bursts" icon="lock" value={db.security.filter((e) => e.kind === 'failed_login_burst').length} hint="Last 30 days" />
        <StatCard label="Resolved" icon="checkCircle" value={db.security.length - open.length} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label="Status"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'open', label: 'Open', count: open.length },
              { value: 'resolved', label: 'Resolved' },
              { value: 'all', label: 'All' },
            ]}
          />
        </div>
        <DataTable
          caption="Security events"
          rows={events}
          columns={[
            { key: 'severity', header: 'Severity', render: (e) => <StatusBadge status={e.severity === 'low' ? 'minor' : e.severity} /> },
            { key: 'summary', header: 'Event', primary: true, render: (e) => <span><span className="strong" style={{ display: 'block' }}>{KIND_LABELS[e.kind]}</span><span className="text-sm text-muted">{e.summary}</span></span> },
            { key: 'ip', header: 'Source', render: (e) => <span className="mono">{e.ip_address}</span> },
            { key: 'when', header: 'Detected', render: (e) => formatRelative(e.created_at) },
            { key: 'status', header: 'Status', render: (e) => <StatusBadge status={e.resolved ? 'resolved' : 'open'} /> },
            {
              key: 'action',
              header: <span className="sr-only">Action</span>,
              align: 'right',
              render: (e) => (
                <Button size="sm" variant={e.resolved ? 'ghost' : 'secondary'} onClick={() => (e.resolved ? attempt(() => actions.resolveSecurityEvent(e.id, false), { toast, success: 'Event reopened' }) : setResolving(e))}>
                  {e.resolved ? 'Reopen' : 'Resolve'}
                </Button>
              ),
            },
          ]}
        />
      </Card>
      <ConfirmDialog
        open={Boolean(resolving)}
        tone="warning"
        onClose={() => setResolving(null)}
        onConfirm={() => {
          attempt(() => actions.resolveSecurityEvent(resolving.id, true), { toast, success: 'Security event resolved' })
          setResolving(null)
        }}
        title="Mark this event as resolved?"
        body="Confirm you have investigated it and taken any action needed, such as resetting credentials or blocking the source address. Your name is recorded against the resolution."
        confirmLabel="Mark resolved"
      />
    </>
  )
}

export function SystemHealth() {
  const components = [
    { name: 'API (Django REST)', status: 'operational', latency: 84, uptime: 99.98, icon: 'server' },
    { name: 'PostgreSQL primary', status: 'operational', latency: 6, uptime: 99.99, icon: 'layers' },
    { name: 'Authentication (JWT)', status: 'operational', latency: 41, uptime: 100, icon: 'key' },
    { name: 'Report exports', status: 'degraded', latency: 1840, uptime: 99.71, icon: 'download' },
    { name: 'Email notifications', status: 'operational', latency: 310, uptime: 99.9, icon: 'mail' },
  ]
  const degraded = components.filter((c) => c.status !== 'operational')
  return (
    <>
      <PageHeader title="System health" description="Live status of platform services." actions={<span className="text-sm text-muted row" style={{ '--gap': '6px' }}><span className="live-dot" /> Checked every 30 seconds</span>} />
      {degraded.length > 0 ? (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="warning" title={`${degraded.length} service degraded`}>Report exports are slower than usual. Orders, bookings and payments are unaffected.</Alert>
        </div>
      ) : (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="success" title="All systems operational" />
        </div>
      )}
      <div className="grid grid--3">
        {components.map((c) => (
          <Card key={c.name}>
            <div className="row row--between" style={{ marginBottom: 16 }}>
              <span className="row">
                <span className="stat__icon">
                  <Icon name={c.icon} />
                </span>
                <span className="strong">{c.name}</span>
              </span>
              <StatusBadge status={c.status} />
            </div>
            <DetailList items={[['Response time', `${c.latency} ms`], ['Uptime · 30 days', `${c.uptime}%`]]} />
            <div style={{ marginTop: 12 }}>
              <ProgressBar value={c.uptime - 99} max={1} tone={c.status === 'operational' ? 'success' : 'warning'} label={`${c.name} uptime`} />
            </div>
          </Card>
        ))}
      </div>
      <p className="text-xs text-subtle" style={{ marginTop: 16 }}>
        The API already exposes <span className="mono">/health/live</span> and <span className="mono">/health/ready</span>. A per-service breakdown endpoint is needed to replace these sample figures.
      </p>
    </>
  )
}
