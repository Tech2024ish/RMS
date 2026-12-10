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
import { formatDateTime, formatRelative, fullName } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { codeLabel } from '../../../i18n/labels'
import { AUDIT_ACTIONS, describe } from '../../business/pages/Audit'

export function AuditLogs() {
  const { db } = useData()
  const { t, k } = useT('admin.monitoring')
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
        title={k('auditTitle')}
        description={k('auditDescription')}
        actions={<Button variant="secondary" icon="download" onClick={() => downloadCsv(events.map((e) => ({ id: e.id, timestamp: e.created_at, actor: e.actor_email, restaurant: db.restaurants.find((r) => r.id === e.restaurant_id)?.name ?? '', action: e.action, record: `${e.resource_type}:${e.resource_id}` })), 'platform-audit-log')}>{t('business.payments.exportCsv')}</Button>}
      />
      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label={k('scope')}
            value={scope}
            onChange={setScope}
            options={[
              { value: 'all', label: k('scopes.all') },
              { value: 'auth', label: k('scopes.auth') },
              { value: 'restaurant', label: k('scopes.restaurant') },
            ]}
          />
          <Select value={action} onChange={(e) => setAction(e.target.value)} aria-label={t('business.audit.col.action')} style={{ width: 230 }}>
            <option value="">{t('business.audit.allActions')}</option>
            {AUDIT_ACTIONS.map((a) => (
              <option key={a} value={a}>{codeLabel('audit', a)}</option>
            ))}
          </Select>
        </div>
        <DataTable
          caption={k('auditTitle')}
          rows={pager.slice}
          onRowClick={(e) => setSelected(e.id)}
          columns={[
            { key: 'at', header: t('business.audit.col.timestamp'), render: (e) => formatDateTime(e.created_at) },
            { key: 'actor', header: t('business.audit.col.user'), primary: true, render: (e) => <span className="strong">{name(e)}</span> },
            { key: 'restaurant', header: t('admin.restaurants.col.restaurant'), render: (e) => db.restaurants.find((r) => r.id === e.restaurant_id)?.name ?? <span className="text-subtle">{k('platform')}</span> },
            { key: 'action', header: t('business.audit.col.action'), render: (e) => codeLabel('audit', e.action) },
            { key: 'record', header: k('record'), mobile: false, render: (e) => <span className="mono">{e.resource_type}:{e.resource_id}</span> },
          ]}
        />
        <Pagination {...pager} />
      </Card>
      <Drawer open={Boolean(event)} onClose={() => setSelected(null)} title={event ? codeLabel('audit', event.action) : ''} description={event ? formatDateTime(event.created_at) : ''}>
        {event && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <DetailList items={[[t('business.audit.col.user'), name(event)], [t('auth.fields.email'), event.actor_email ?? '—'], [t('admin.restaurants.col.restaurant'), db.restaurants.find((r) => r.id === event.restaurant_id)?.name ?? k('platform')], [k('record'), `${event.resource_type}:${event.resource_id}`]]} />
            <p className="text-sm">{describe(event)}</p>
            <pre className="audit-meta">{JSON.stringify(event.metadata, null, 2)}</pre>
          </div>
        )}
      </Drawer>
    </>
  )
}


export function SecurityEvents() {
  const { db, actions } = useData()
  const { t, k } = useT('admin.monitoring')
  const toast = useToast()
  const [filter, setFilter] = useState('open')
  const [resolving, setResolving] = useState(null)
  const events = db.security.filter((e) => filter === 'all' || (filter === 'open' ? !e.resolved : e.resolved)).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const open = db.security.filter((e) => !e.resolved)
  return (
    <>
      <PageHeader title={k('securityTitle')} description={k('securityDescription')} />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('openEvents')} icon="alert" value={open.length} />
        <StatCard label={k('highSeverity')} icon="shield" value={open.filter((e) => e.severity === 'high').length} />
        <StatCard label={k('failedBursts')} icon="lock" value={db.security.filter((e) => e.kind === 'failed_login_burst').length} hint={k('last30')} />
        <StatCard label={t('status.resolved')} icon="checkCircle" value={db.security.length - open.length} />
      </div>
      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label={t('business.team.col.status')}
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'open', label: t('status.open'), count: open.length },
              { value: 'resolved', label: t('status.resolved') },
              { value: 'all', label: t('ui.all') },
            ]}
          />
        </div>
        <DataTable
          caption={k('securityTitle')}
          rows={events}
          columns={[
            { key: 'severity', header: k('severity'), render: (e) => <StatusBadge status={e.severity === 'low' ? 'minor' : e.severity} /> },
            { key: 'summary', header: k('event'), primary: true, render: (e) => <span><span className="strong" style={{ display: 'block' }}>{codeLabel('securityKind', e.kind)}</span><span className="text-sm text-muted">{e.summary}</span></span> },
            { key: 'ip', header: k('source'), render: (e) => <span className="mono">{e.ip_address}</span> },
            { key: 'when', header: k('detected'), render: (e) => formatRelative(e.created_at) },
            { key: 'status', header: t('business.team.col.status'), render: (e) => <StatusBadge status={e.resolved ? 'resolved' : 'open'} /> },
            {
              key: 'action',
              header: <span className="sr-only">{t('business.audit.col.action')}</span>,
              align: 'right',
              render: (e) => (
                <Button size="sm" variant={e.resolved ? 'ghost' : 'secondary'} onClick={() => (e.resolved ? attempt(() => actions.resolveSecurityEvent(e.id, false), { toast, success: k('reopened') }) : setResolving(e))}>
                  {e.resolved ? k('reopen') : k('resolve')}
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
          attempt(() => actions.resolveSecurityEvent(resolving.id, true), { toast, success: k('resolved') })
          setResolving(null)
        }}
        title={k('resolveTitle')}
        body={k('resolveBody')}
        confirmLabel={k('markResolved')}
      />
    </>
  )
}

// Names live under admin.monitoring.components.<key>.
const HEALTH_COMPONENTS = [
  ['api', 'server'],
  ['database', 'layers'],
  ['authentication', 'key'],
  ['reports', 'download'],
  ['email', 'mail'],
]
const HEALTH_POLL_MS = 30000

/** Measured checks from GET /admin/health/, refreshed every 30 seconds. */
export function SystemHealth() {
  const { db, actions } = useData()
  const { k } = useT('admin.monitoring')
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
  const components = health ? HEALTH_COMPONENTS.map(([key, icon]) => ({ key, name: k(`components.${key}`), icon, ...health.components[key] })) : []
  const down = components.filter((c) => c.status === 'down')
  return (
    <>
      <PageHeader
        title={k('healthTitle')}
        description={k('healthDescription')}
        actions={
          <span className="text-sm text-muted row" style={{ '--gap': '6px' }}>
            <span className="live-dot" /> {checkedAt ? k('checked', { when: formatRelative(checkedAt.toISOString()) }) : k('checking')}
          </span>
        }
      />
      <div style={{ marginBottom: 20 }}>
        {error ? (
          <Alert tone="danger" title={k('checkFailed')}>{error}</Alert>
        ) : !health ? null : down.length > 0 ? (
          <Alert tone="danger" title={k('failing', { count: down.length })}>{down.map((c) => `${c.name}: ${c.detail}`).join(' · ')}</Alert>
        ) : (
          <Alert tone="success" title={k('allOperational')} />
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
                [k('responseTime'), c.key === 'api' ? k('thisRequest') : `${c.latency_ms} ms`],
                [k('detail'), c.status === 'development' ? k('devEmail') : c.detail],
              ]}
            />
          </Card>
        ))}
      </div>
      {health && (
        <p className="text-xs text-subtle" style={{ marginTop: 16 }}>
          {k('counts', { users: health.counts.users, restaurants: health.counts.restaurants, events: health.counts.open_security_events })}
        </p>
      )}
    </>
  )
}
