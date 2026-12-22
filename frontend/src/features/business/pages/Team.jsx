import { useMemo, useState } from 'react'
import {
  Alert,
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DetailList,
  Drawer,
  DropdownMenu,
  Field,
  Input,
  Modal,
  PageHeader,
  SearchInput,
  SegmentedControl,
  StatCard,
  StatusBadge,
  rules,
  schema,
  useForm,
  useToast,
} from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { formatDate, formatRelative, fullName, isValidDate } from '../../../utils/format'
import { DAY_MS, useNow } from '../../../utils/useNow'
import { useT } from '../../../i18n/I18nProvider'
import { codeLabel } from '../../../i18n/labels'
import { statusLabel } from '../../../components/ui'

// The owner is not in the members API, so their row (added by loadMembers) has no created_at.
const memberSince = (m) => (isValidDate(m.created_at) ? formatDate(m.created_at) : '—')

function InviteModal({ open, onClose, rid }) {
  const { actions } = useData()
  const { t, k } = useT('business.team')
  const toast = useToast()
  const form = useForm({ email: '', role: 'staff' }, schema({ email: rules.email }))
  const submit = form.handleSubmit(async (values) => {
    const ok = await attempt(() => actions.addMember(rid, values), {
      toast,
      setErrors: form.setErrors,
      success: [k('added'), k('addedBody', { email: values.email })],
    })
    if (ok) onClose()
  })
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={k('addTitle')}
      description={k('addDescription')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('ui.cancel')}
          </Button>
          <Button type="submit" form="invite-form" icon="mail">
            {k('addToTeam')}
          </Button>
        </>
      }
    >
      <form id="invite-form" className="form-grid" onSubmit={submit} noValidate>
        <Field label={t('auth.fields.email')} required error={form.errors.email}>
          <Input type="email" autoComplete="off" {...form.bind('email')} placeholder="name@restaurant.com" data-autofocus />
        </Field>
        <div className="field">
          <span className="field__label">{k('col.role')}</span>
          <div className="choice-grid" role="radiogroup" aria-label={k('col.role')}>
            {['staff', 'manager'].map((role) => (
              <button key={role} type="button" role="radio" aria-checked={form.values.role === role} className="choice" onClick={() => form.set('role', role)}>
                <span className="strong text-sm">{statusLabel(role)}</span>
                <span className="text-xs text-muted">{k(`help.${role}`)}</span>
              </button>
            ))}
          </div>
        </div>
        <Alert tone="info">{k('needAccount')}</Alert>
      </form>
    </Modal>
  )
}

export default function Team() {
  const { db, version, actions, user } = useData()
  const { t, k } = useT('business.team')
  const { rid, restaurant, can } = useWorkspace()
  const toast = useToast()
  const [inviting, setInviting] = useState(false)
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [selected, setSelected] = useState(null)
  const [removing, setRemoving] = useState(null)
  const now = useNow()
  const owner = can('owner')

  const members = useMemo(
    () =>
      db.memberships
        .filter((m) => m.restaurant_id === rid)
        .map((m) => ({ ...m, user: db.users.find((u) => u.id === m.user_id) }))
        .sort((a, b) => ['owner', 'manager', 'staff'].indexOf(a.role) - ['owner', 'manager', 'staff'].indexOf(b.role)),
    [db, version, rid], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const visible = members.filter((m) => (role === 'all' || m.role === role) && `${fullName(m.user)} ${m.email}`.toLowerCase().includes(query.toLowerCase()))
  const member = selected && members.find((m) => m.id === selected)
  const activity = member ? db.audit.filter((e) => e.actor_id === member.user_id && (e.restaurant_id === rid || e.restaurant_id === null)).slice(0, 5) : []

  const changeRole = (m, next) => attempt(() => actions.changeMemberRole(m.id, next), { toast, success: k('nowRole', { name: fullName(m.user), role: statusLabel(next) }) })

  return (
    <>
      <PageHeader
        title={k('title')}
        description={k('description', { name: restaurant.name })}
        actions={owner && <Button icon="plus" onClick={() => setInviting(true)}>{k('addMember')}</Button>}
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label={k('members')} icon="users" value={members.length} hint={k('membersHint')} />
        <StatCard label={k('managers')} icon="shield" value={members.filter((m) => m.role === 'manager').length} hint={k('managersHint')} />
        <StatCard label={statusLabel('staff')} icon="user" value={members.filter((m) => m.role === 'staff').length} hint={k('staffHint')} />
        <StatCard label={k('activeWeek')} icon="activity" value={members.filter((m) => m.user?.last_login && now - new Date(m.user.last_login) < 7 * DAY_MS).length} hint={k('activeWeekHint')} />
      </div>
      {!owner && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="info">{k('ownerOnly')}</Alert>
        </div>
      )}
      <Card flush>
        <div className="toolbar">
          <SearchInput label={k('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label={k('col.role')}
            value={role}
            onChange={setRole}
            options={[
              { value: 'all', label: t('ui.all') },
              { value: 'owner', label: statusLabel('owner') },
              { value: 'manager', label: k('managers') },
              { value: 'staff', label: statusLabel('staff') },
            ]}
          />
        </div>
        <DataTable
          caption={k('members')}
          rows={visible}
          onRowClick={(m) => setSelected(m.id)}
          columns={[
            {
              key: 'name',
              header: k('col.member'),
              primary: true,
              render: (m) => (
                <span className="row">
                  <Avatar name={fullName(m.user)} size={32} />
                  <span>
                    <span className="strong" style={{ display: 'block' }}>
                      {fullName(m.user)} {m.user_id === user.id && <span className="text-subtle">{k('you')}</span>}
                    </span>
                    <span className="text-xs text-subtle">{m.email}</span>
                  </span>
                </span>
              ),
            },
            { key: 'role', header: k('col.role'), render: (m) => <StatusBadge status={m.role} /> },
            { key: 'status', header: k('col.status'), render: (m) => <StatusBadge status={m.user?.is_active ? 'active' : 'deactivated'} /> },
            { key: 'last', header: k('col.lastActive'), render: (m) => (m.user?.last_login ? formatRelative(m.user.last_login) : t('business.inventory.never')) },
            { key: 'joined', header: k('col.since'), mobile: false, render: memberSince },
            {
              key: 'actions',
              header: <span className="sr-only">{t('business.inventory.col.actions')}</span>,
              align: 'right',
              mobile: false,
              render: (m) =>
                owner &&
                m.role !== 'owner' && (
                  <DropdownMenu
                    label={t('business.menu.dishActions', { name: fullName(m.user) })}
                    items={[
                      { label: m.role === 'staff' ? k('promote') : k('demote'), icon: 'shield', onClick: () => changeRole(m, m.role === 'staff' ? 'manager' : 'staff') },
                      { divider: true },
                      { label: k('remove'), icon: 'trash', danger: true, onClick: () => setRemoving(m) },
                    ]}
                  />
                ),
            },
          ]}
        />
      </Card>

      <Drawer
        open={Boolean(member)}
        onClose={() => setSelected(null)}
        title={member ? fullName(member.user) : ''}
        description={member?.email}
        footer={
          member &&
          owner &&
          member.role !== 'owner' && (
            <Button variant="ghost" style={{ color: 'var(--color-danger)', marginRight: 'auto' }} onClick={() => setRemoving(member)}>
              {k('remove')}
            </Button>
          )
        }
      >
        {member && (
          <div className="stack" style={{ '--gap': '24px' }}>
            <DetailList
              items={[
                [k('col.role'), <StatusBadge key="r" status={member.role} />],
                [k('account'), <StatusBadge key="s" status={member.user?.is_active ? 'active' : 'deactivated'} />],
                [k('col.since'), memberSince(member)],
                [k('lastSignIn'), member.user?.last_login ? formatRelative(member.user.last_login) : t('business.inventory.never')],
              ]}
            />
            {owner && member.role !== 'owner' && (
              <div className="field">
                <span className="field__label">{k('col.role')}</span>
                <SegmentedControl
                  label={k('col.role')}
                  value={member.role}
                  onChange={(next) => changeRole(member, next)}
                  options={[
                    { value: 'staff', label: statusLabel('staff') },
                    { value: 'manager', label: statusLabel('manager') },
                  ]}
                />
                <p className="field__hint">{k(`help.${member.role}`)}</p>
              </div>
            )}
            <div>
              <h3 className="card__title" style={{ marginBottom: 8 }}>{k('recentActivity')}</h3>
              {activity.length ? (
                activity.map((e) => (
                  <div key={e.id} className="list-row">
                    <span className="text-sm spacer">{codeLabel('audit', e.action)}</span>
                    <span className="list-row__meta">{formatRelative(e.created_at)}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted">{k('noActivity')}</p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {inviting && <InviteModal open onClose={() => setInviting(false)} rid={rid} />}
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          attempt(() => actions.removeMember(removing.id), { toast, success: k('removed', { name: fullName(removing.user) }) })
          setRemoving(null)
          setSelected(null)
        }}
        title={k('removeTitle', { name: removing ? fullName(removing.user) : '' })}
        body={k('removeBody', { name: restaurant.name })}
        confirmLabel={k('removeConfirm')}
      />
    </>
  )
}
