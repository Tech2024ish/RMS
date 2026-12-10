/*
 * Admin → Messages: the inbox for the landing page's "Contact us" form
 * (questions, suggestions and website issues), served by /api/v1/admin/messages/.
 */
import { useState } from 'react'
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  Drawer,
  EmptyState,
  PageHeader,
  Pagination,
  SearchInput,
  SegmentedControl,
  Select,
  StatCard,
  usePagination,
  useToast,
} from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { useT } from '../../../i18n/I18nProvider'
import { LANGUAGES } from '../../../i18n/languages'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatRelative } from '../../../utils/format'
import { CONTACT_TOPICS } from '../../marketing/contact'

// Labels: admin.messages.state.<status>. Language names are shown in their own language.
const STATUS_TONE = { new: 'brand', read: 'neutral', archived: 'neutral' }
const languageName = (code) => LANGUAGES.find((l) => l.code === code)?.label ?? code
const WEEK = 7 * 24 * 60 * 60 * 1000

function snippet(text, max = 90) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export default function Messages() {
  const { db, actions } = useData()
  const { t, k } = useT('admin.messages')
  const toast = useToast()
  const [view, setView] = useState('inbox')
  const [topic, setTopic] = useState('')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [openedAt] = useState(() => Date.now())

  const all = [...(db.messages ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at))
  const unread = all.filter((m) => m.status === 'new')
  const topicLabel = (value) => t(`landing.contact.topics.${value}`)
  const q = query.trim().toLowerCase()
  const visible = all.filter(
    (m) =>
      (view === 'all' || (view === 'inbox' ? m.status !== 'archived' : view === 'unread' ? m.status === 'new' : m.status === 'archived')) &&
      (!topic || m.topic === topic) &&
      (!q || `${m.name} ${m.email} ${m.subject} ${m.message}`.toLowerCase().includes(q)),
  )
  const pager = usePagination(visible, 15)
  const selected = selectedId && all.find((m) => m.id === selectedId)

  const open = (m) => {
    setSelectedId(m.id)
    if (m.status === 'new') attempt(() => actions.setMessageStatus(m.id, 'read'), { toast })
  }
  const setStatus = (m, status, success) => attempt(() => actions.setMessageStatus(m.id, status), { toast, success })
  const replyHref = (m) => `mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject || topicLabel(m.topic)}`)}&body=${encodeURIComponent(`\n\n---\n${k('wrote', { name: m.name, when: formatDateTime(m.created_at) })}\n> ${m.message.replace(/\n/g, '\n> ')}`)}`
  const recent = all.filter((m) => openedAt - new Date(m.created_at).getTime() < WEEK)

  return (
    <>
      <PageHeader
        title={t('admin.nav.messages')}
        description={k('description')}
        actions={
          <Button
            variant="secondary"
            icon="download"
            disabled={!visible.length}
            onClick={() => downloadCsv(visible.map((m) => ({ id: m.id, received: m.created_at, status: m.status, name: m.name, email: m.email, phone: m.phone, topic: m.topic, subject: m.subject, language: m.language, message: m.message })), 'contact-messages')}
          >
            {t('business.payments.exportCsv')}
          </Button>
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('state.new')} icon="mail" value={unread.length} />
        <StatCard label={k('thisWeek')} icon="calendar" value={recent.length} hint={k('last7')} />
        <StatCard label={k('suggestions')} icon="star" value={all.filter((m) => m.topic === 'suggestion').length} />
        <StatCard label={k('issues')} icon="alert" value={all.filter((m) => m.topic === 'website_issue' && m.status !== 'archived').length} hint={k('notArchived')} />
      </div>

      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label={k('folder')}
            value={view}
            onChange={setView}
            options={[
              { value: 'inbox', label: k('inbox') },
              { value: 'unread', label: k('state.new'), count: unread.length },
              { value: 'archived', label: k('state.archived') },
              { value: 'all', label: t('ui.all') },
            ]}
          />
          <Select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label={k('col.topic')} style={{ width: 220 }}>
            <option value="">{k('allTopics')}</option>
            {CONTACT_TOPICS.map((value) => (
              <option key={value} value={value}>
                {topicLabel(value)}
              </option>
            ))}
          </Select>
          <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {visible.length ? (
          <>
            <DataTable
              caption={k('caption')}
              rows={pager.slice}
              onRowClick={open}
              columns={[
                {
                  key: 'from',
                  header: k('col.from'),
                  primary: true,
                  render: (m) => (
                    <span>
                      <span className={m.status === 'new' ? 'strong' : undefined} style={{ display: 'block' }}>
                        {m.status === 'new' && <span className="live-dot" aria-hidden="true" style={{ marginRight: 8 }} />}
                        {m.name}
                      </span>
                      <span className="text-xs text-subtle">{m.email}</span>
                    </span>
                  ),
                },
                { key: 'topic', header: k('col.topic'), render: (m) => <Badge tone={m.topic === 'website_issue' ? 'warning' : m.topic === 'suggestion' ? 'info' : 'neutral'}>{topicLabel(m.topic)}</Badge> },
                {
                  key: 'message',
                  header: k('col.message'),
                  mobile: false,
                  render: (m) => (
                    <span>
                      {m.subject && <span className={m.status === 'new' ? 'strong' : undefined} style={{ display: 'block' }}>{m.subject}</span>}
                      <span className="text-sm text-muted">{snippet(m.message)}</span>
                    </span>
                  ),
                },
                { key: 'when', header: k('col.received'), render: (m) => <span title={formatDateTime(m.created_at)}>{formatRelative(m.created_at)}</span> },
                { key: 'status', header: t('business.team.col.status'), render: (m) => <Badge tone={STATUS_TONE[m.status]} dot>{k(`state.${m.status}`)}</Badge> },
              ]}
            />
            <Pagination {...pager} />
          </>
        ) : (
          <EmptyState
            icon="mail"
            title={all.length ? k('noMatch') : k('none')}
            body={all.length ? k('noMatchBody') : k('noneBody')}
          />
        )}
      </Card>

      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        title={selected ? selected.subject || topicLabel(selected.topic) : ''}
        description={selected ? `${selected.name} · ${formatDateTime(selected.created_at)}` : ''}
        footer={
          selected && (
            <div className="row" style={{ '--gap': '8px', flexWrap: 'wrap', width: '100%' }}>
              <Button variant="ghost" icon="trash" onClick={() => setDeleting(selected)}>
                {t('ui.delete')}
              </Button>
              <span className="spacer" />
              {selected.status === 'archived' ? (
                <Button variant="secondary" onClick={() => setStatus(selected, 'read', k('movedToInbox'))}>
                  {k('moveToInbox')}
                </Button>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => setStatus(selected, 'new', k('markedUnread')) && setSelectedId(null)}>
                    {k('markUnread')}
                  </Button>
                  <Button variant="secondary" onClick={() => setStatus(selected, 'archived', k('archived')) && setSelectedId(null)}>
                    {k('archive')}
                  </Button>
                </>
              )}
              <a className="btn btn--primary" href={replyHref(selected)}>
                {k('reply')}
              </a>
            </div>
          )
        }
      >
        {selected && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <DetailList
              items={[
                [k('name'), selected.name],
                [t('auth.fields.email'), <a key="email" href={`mailto:${selected.email}`}>{selected.email}</a>],
                [t('auth.fields.phone'), selected.phone ? <a key="phone" href={`tel:${selected.phone.replace(/[^\d+]/g, '')}`}>{selected.phone}</a> : '—'],
                [k('col.topic'), topicLabel(selected.topic)],
                [t('prefs.language'), selected.language ? languageName(selected.language) : '—'],
                [t('business.team.col.status'), k(`state.${selected.status}`)],
              ]}
            />
            <div className="card" style={{ padding: 16, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {selected.message}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          attempt(() => actions.deleteMessage(deleting.id), { toast, success: k('deleted') })
          setDeleting(null)
          setSelectedId(null)
        }}
        title={k('deleteTitle')}
        body={deleting ? k('deleteBody', { name: deleting.name }) : ''}
        confirmLabel={k('deleteConfirm')}
      />
    </>
  )
}
