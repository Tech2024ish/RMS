/*
 * Admin → Messages: the inbox for the landing page's "Contact us" form
 * (questions, suggestions and website issues). Runs on the demo database like
 * the rest of the admin preview; a backend would serve it from a proposed
 * /admin/messages/ endpoint.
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
import { useI18n } from '../../../i18n/I18nProvider'
import { downloadCsv } from '../../../utils/csv'
import { formatDateTime, formatRelative } from '../../../utils/format'
import { CONTACT_TOPICS } from '../../marketing/contact'

const STATUS_BADGE = { new: ['brand', 'Unread'], read: ['neutral', 'Read'], archived: ['neutral', 'Archived'] }
const LANGUAGES = { en: 'English', fr: 'Français', rw: 'Kinyarwanda' }
const WEEK = 7 * 24 * 60 * 60 * 1000

function snippet(text, max = 90) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

export default function Messages() {
  const { db, actions } = useData()
  const { t } = useI18n()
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
  const replyHref = (m) => `mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject || topicLabel(m.topic)}`)}&body=${encodeURIComponent(`\n\n---\n${m.name} wrote on ${formatDateTime(m.created_at)}:\n> ${m.message.replace(/\n/g, '\n> ')}`)}`
  const recent = all.filter((m) => openedAt - new Date(m.created_at).getTime() < WEEK)

  return (
    <>
      <PageHeader
        title="Messages"
        description="Questions, suggestions and website issues sent from the “Contact us” form on the public site."
        actions={
          <Button
            variant="secondary"
            icon="download"
            disabled={!visible.length}
            onClick={() => downloadCsv(visible.map((m) => ({ id: m.id, received: m.created_at, status: m.status, name: m.name, email: m.email, phone: m.phone, topic: m.topic, subject: m.subject, language: m.language, message: m.message })), 'contact-messages')}
          >
            Export CSV
          </Button>
        }
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Unread" icon="mail" value={unread.length} />
        <StatCard label="Received this week" icon="calendar" value={recent.length} hint="Last 7 days" />
        <StatCard label="Suggestions" icon="star" value={all.filter((m) => m.topic === 'suggestion').length} />
        <StatCard label="Website issues" icon="alert" value={all.filter((m) => m.topic === 'website_issue' && m.status !== 'archived').length} hint="Not archived" />
      </div>

      <Card flush>
        <div className="toolbar">
          <SegmentedControl
            label="Folder"
            value={view}
            onChange={setView}
            options={[
              { value: 'inbox', label: 'Inbox' },
              { value: 'unread', label: 'Unread', count: unread.length },
              { value: 'archived', label: 'Archived' },
              { value: 'all', label: 'All' },
            ]}
          />
          <Select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Topic" style={{ width: 220 }}>
            <option value="">All topics</option>
            {CONTACT_TOPICS.map((value) => (
              <option key={value} value={value}>
                {topicLabel(value)}
              </option>
            ))}
          </Select>
          <SearchInput label="Search name, email or text" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {visible.length ? (
          <>
            <DataTable
              caption="Contact messages"
              rows={pager.slice}
              onRowClick={open}
              columns={[
                {
                  key: 'from',
                  header: 'From',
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
                { key: 'topic', header: 'Topic', render: (m) => <Badge tone={m.topic === 'website_issue' ? 'warning' : m.topic === 'suggestion' ? 'info' : 'neutral'}>{topicLabel(m.topic)}</Badge> },
                {
                  key: 'message',
                  header: 'Message',
                  mobile: false,
                  render: (m) => (
                    <span>
                      {m.subject && <span className={m.status === 'new' ? 'strong' : undefined} style={{ display: 'block' }}>{m.subject}</span>}
                      <span className="text-sm text-muted">{snippet(m.message)}</span>
                    </span>
                  ),
                },
                { key: 'when', header: 'Received', render: (m) => <span title={formatDateTime(m.created_at)}>{formatRelative(m.created_at)}</span> },
                { key: 'status', header: 'Status', render: (m) => <Badge tone={STATUS_BADGE[m.status][0]} dot>{STATUS_BADGE[m.status][1]}</Badge> },
              ]}
            />
            <Pagination {...pager} />
          </>
        ) : (
          <EmptyState
            icon="mail"
            title={all.length ? 'No messages match these filters' : 'No messages yet'}
            body={all.length ? 'Try another folder or topic, or clear the search.' : 'Messages sent from the “Contact us” form on the landing page appear here.'}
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
                Delete
              </Button>
              <span className="spacer" />
              {selected.status === 'archived' ? (
                <Button variant="secondary" onClick={() => setStatus(selected, 'read', 'Moved back to the inbox')}>
                  Move to inbox
                </Button>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => setStatus(selected, 'new', 'Marked as unread') && setSelectedId(null)}>
                    Mark unread
                  </Button>
                  <Button variant="secondary" onClick={() => setStatus(selected, 'archived', 'Message archived') && setSelectedId(null)}>
                    Archive
                  </Button>
                </>
              )}
              <a className="btn btn--primary" href={replyHref(selected)}>
                Reply by email
              </a>
            </div>
          )
        }
      >
        {selected && (
          <div className="stack" style={{ '--gap': '20px' }}>
            <DetailList
              items={[
                ['Name', selected.name],
                ['Email', <a key="email" href={`mailto:${selected.email}`}>{selected.email}</a>],
                ['Phone', selected.phone ? <a key="phone" href={`tel:${selected.phone.replace(/[^\d+]/g, '')}`}>{selected.phone}</a> : '—'],
                ['Topic', topicLabel(selected.topic)],
                ['Language', LANGUAGES[selected.language] ?? selected.language ?? '—'],
                ['Status', STATUS_BADGE[selected.status][1]],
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
          attempt(() => actions.deleteMessage(deleting.id), { toast, success: 'Message deleted' })
          setDeleting(null)
          setSelectedId(null)
        }}
        title="Delete this message?"
        body={deleting ? `The message from ${deleting.name} is removed permanently. Archive it instead if you may need it later.` : ''}
        confirmLabel="Delete message"
      />
    </>
  )
}
