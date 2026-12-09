import { useEffect, useState } from 'react'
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

const HEALTH_COMPONENTS = [
  ['api', 'API (Django REST)', 'server'],
  ['database', 'Database', 'layers'],
  ['authentication', 'Authentication (JWT)', 'key'],
  ['reports', 'Reports', 'download'],
  ['email', 'Email notifications', 'mail'],
]
const HEALTH_POLL_MS = 30000

/** Measured checks from GET /admin/health/, refreshed every 30 seconds. */
export function SystemHealth() {
  const { db, actions } = useData()
  const { loadHealth } = actions
  const [error, setError] = useState('')
  const [checkedAt, setCheckedAt] = useState(null)
  useEffect(() => {
    let cancelled = false
    const check = () =>
      loadHealth()
        .then(() => {
          if (cancelled) return
          setError('')
          setCheckedAt(new Date())
        })
        .catch((err) => !cancelled && setError(err.message))
    check()
    const timer = setInterval(() => !document.hidden && check(), HEALTH_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [loadHealth])
  const health = db.health
  const components = health ? HEALTH_COMPONENTS.map(([key, name, icon]) => ({ key, name, icon, ...health.components[key] })) : []
  const down = components.filter((c) => c.status === 'down')
  return (
    <>
      <PageHeader
        title="System health"
        description="Measured checks of platform services."
        actions={
          <span className="text-sm text-muted row" style={{ '--gap': '6px' }}>
            <span className="live-dot" /> {checkedAt ? `Checked ${formatRelative(checkedAt.toISOString())} · every 30 seconds` : 'Checking…'}
          </span>
        }
      />
      <div style={{ marginBottom: 20 }}>
        {error ? (
          <Alert tone="danger" title="The health check could not run">{error}</Alert>
        ) : !health ? null : down.length > 0 ? (
          <Alert tone="danger" title={`${down.length} service${down.length > 1 ? 's' : ''} failing`}>{down.map((c) => `${c.name}: ${c.detail}`).join(' · ')}</Alert>
        ) : (
          <Alert tone="success" title="All systems operational" />
        )}
      </div>
      <div className="grid grid--3">
        {components.map((c) => (
          <Card key={c.key}>
            <div className="row row--between" style={{ marginBottom: 16 }}>
              <span className="row">
                <span className="stat__icon">
                  <Icon name={c.icon} />
                </span>
                <span className="strong">{c.name}</span>
              </span>
              <StatusBadge status={c.status === 'development' ? 'degraded' : c.status} />
            </div>
            <DetailList
              items={[
                ['Response time', c.key === 'api' ? 'This request' : `${c.latency_ms} ms`],
                ['Detail', c.status === 'development' ? 'Development: emails are printed to the server log, not sent.' : c.detail],
              ]}
            />
          </Card>
        ))}
      </div>
      {health && (
        <p className="text-xs text-subtle" style={{ marginTop: 16 }}>
          {health.counts.users} accounts · {health.counts.restaurants} restaurants · {health.counts.open_security_events} open security events. Uptime history needs an external monitor; these are live checks only.
        </p>
      )}
    </>
  )
}
