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
  QueryState,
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
import { useGateway, useMemberActivity, useTeam } from '../../../data/gateway'
import { API_MODE } from '../../../api/config'
import { formatDate, formatRelative, fullName } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'
import { DAY_MS, useNow } from '../../../utils/useNow'

const ROLE_HELP = {
  manager: 'Runs service: menu, tables, inventory, reports and audit history.',
  staff: 'Takes orders and reservations, records payments and stock movements.',
}

function InviteModal({ open, onClose, onAdded, rid }) {
  const gateway = useGateway()
  const toast = useToast()
  // The API adds members by account ID (`user_id`); it has no lookup by email.
  const form = useForm(
    { email: '', user_id: '', role: 'staff' },
    schema(API_MODE ? { user_id: (v) => (!/^\d+$/.test(String(v).trim()) || Number(v) < 1 ? 'Enter the account ID, a whole number.' : '') } : { email: rules.email }),
  )
  const [submit, saving] = useSubmit(
    form.handleSubmit(async (values) => {
      const ok = await attempt(() => gateway.addMember(rid, API_MODE ? { user_id: Number(values.user_id), role: values.role } : { email: values.email, role: values.role }), {
        toast,
        setErrors: form.setErrors,
        success: ['Team member added', API_MODE ? `Account #${values.user_id} is now ${values.role === 'manager' ? 'a manager' : 'staff'}.` : `${values.email} can now sign in to this restaurant.`],
      })
      if (ok) {
        onAdded()
        onClose()
      }
    }),
  )
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a team member"
      description={API_MODE ? 'They need a RMS account. Ask them for the account ID shown when they sign in.' : 'They need a RMS business account. Use the email they signed up with.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="invite-form" icon="mail" loading={saving}>
            Add to team
          </Button>
        </>
      }
    >
      <form id="invite-form" className="form-grid" onSubmit={submit} noValidate>
        {API_MODE ? (
          <Field label="Account ID" required error={form.errors.user_id} hint="Shown to them after they sign in, while they are not yet part of a restaurant.">
            <Input inputMode="numeric" autoComplete="off" {...form.bind('user_id')} placeholder="e.g. 42" data-autofocus />
          </Field>
        ) : (
          <Field label="Email address" required error={form.errors.email}>
            <Input type="email" autoComplete="off" {...form.bind('email')} placeholder="name@restaurant.com" data-autofocus />
          </Field>
        )}
        <div className="field">
          <span className="field__label">Role</span>
          <div className="choice-grid" role="radiogroup" aria-label="Role">
            {['staff', 'manager'].map((role) => (
              <button key={role} type="button" role="radio" aria-checked={form.values.role === role} className="choice" onClick={() => form.set('role', role)}>
                <span className="strong text-sm">{role === 'staff' ? 'Staff' : 'Manager'}</span>
                <span className="text-xs text-muted">{ROLE_HELP[role]}</span>
              </button>
            ))}
          </div>
        </div>
        {!API_MODE && <Alert tone="info">Try a demo account: yusuf.demir@olea.demo is already a member at Olea. Use priya@saffronsmoke.demo to add someone new.</Alert>}
      </form>
    </Modal>
  )
}

export default function Team() {
  const { user } = useData()
  const gateway = useGateway()
  const { rid, restaurant, can, allowed } = useWorkspace()
  const toast = useToast()
  const [inviting, setInviting] = useState(false)
  const [query, setQuery] = useState('')
  const [role, setRole] = useState('all')
  const [selected, setSelected] = useState(null)
  const [removing, setRemoving] = useState(null)
  const now = useNow()
  const owner = can('owner')

  const team = useTeam(restaurant, { includeOwner: owner })
  const members = useMemo(
    () => (team.data ?? []).slice().sort((a, b) => ['owner', 'manager', 'staff'].indexOf(a.role) - ['owner', 'manager', 'staff'].indexOf(b.role)),
    [team.data],
  )
  const visible = members.filter((m) => (role === 'all' || m.role === role) && `${fullName(m.user)} ${m.email}`.toLowerCase().includes(query.toLowerCase()))
  const member = selected && members.find((m) => m.id === selected)
  const activity = useMemberActivity(rid, member?.user_id, { enabled: Boolean(member) && allowed('viewAudit') }).data ?? []
  // The API does not expose account status or sign-in times for members.
  const known = (m) => m.user?.last_login !== undefined

  const changeRole = async (m, next) => {
    if (await attempt(() => gateway.changeMemberRole(rid, m.id, next), { toast, success: `${fullName(m.user)} is now ${next}` })) team.reload()
  }

  return (
    <>
      <PageHeader
        title="Staff & members"
        description={`Everyone who can sign in to ${restaurant.name}, and what they can do.`}
        actions={owner && <Button icon="plus" onClick={() => setInviting(true)}>Add member</Button>}
      />
      <div className="grid grid--4" style={{ marginBottom: 24 }}>
        <StatCard label="Team members" icon="users" value={members.length} hint="Including the owner" />
        <StatCard label="Managers" icon="shield" value={members.filter((m) => m.role === 'manager').length} hint="Full operational access" />
        <StatCard label="Staff" icon="user" value={members.filter((m) => m.role === 'staff').length} hint="Service access" />
        <StatCard
          label="Active this week"
          icon="activity"
          value={API_MODE ? '—' : members.filter((m) => m.user?.last_login && now - new Date(m.user.last_login) < 7 * DAY_MS).length}
          hint={API_MODE ? 'Sign-in times are not available yet' : 'Signed in within 7 days'}
        />
      </div>
      {!owner && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="info">Only the restaurant owner can add members or change roles.</Alert>
        </div>
      )}
      <QueryState query={team} label="the team">
      <Card flush>
        <div className="toolbar">
          <SearchInput label="Search team" value={query} onChange={(e) => setQuery(e.target.value)} />
          <SegmentedControl
            label="Role"
            value={role}
            onChange={setRole}
            options={[
              { value: 'all', label: 'All' },
              { value: 'owner', label: 'Owner' },
              { value: 'manager', label: 'Managers' },
              { value: 'staff', label: 'Staff' },
            ]}
          />
        </div>
        <DataTable
          caption="Team members"
          rows={visible}
          onRowClick={(m) => setSelected(m.id)}
          columns={[
            {
              key: 'name',
              header: 'Member',
              primary: true,
              render: (m) => (
                <span className="row">
                  <Avatar name={fullName(m.user)} size={32} />
                  <span>
                    <span className="strong" style={{ display: 'block' }}>
                      {fullName(m.user)} {m.user_id === user.id && <span className="text-subtle">(you)</span>}
                    </span>
                    <span className="text-xs text-subtle">{m.email}</span>
                  </span>
                </span>
              ),
            },
            { key: 'role', header: 'Role', render: (m) => <StatusBadge status={m.role} /> },
            { key: 'status', header: 'Status', render: (m) => (known(m) ? <StatusBadge status={m.user?.is_active ? 'active' : 'deactivated'} /> : <span className="text-subtle">—</span>) },
            { key: 'last', header: 'Last active', render: (m) => (!known(m) ? '—' : m.user?.last_login ? formatRelative(m.user.last_login) : 'Never') },
            { key: 'joined', header: 'Member since', mobile: false, render: (m) => formatDate(m.created_at) },
            {
              key: 'actions',
              header: <span className="sr-only">Actions</span>,
              align: 'right',
              mobile: false,
              render: (m) =>
                owner &&
                m.role !== 'owner' && (
                  <DropdownMenu
                    label={`Actions for ${fullName(m.user)}`}
                    items={[
                      { label: m.role === 'staff' ? 'Promote to manager' : 'Change to staff', icon: 'shield', onClick: () => changeRole(m, m.role === 'staff' ? 'manager' : 'staff') },
                      { divider: true },
                      { label: 'Remove from team', icon: 'trash', danger: true, onClick: () => setRemoving(m) },
                    ]}
                  />
                ),
            },
          ]}
        />
      </Card>
      </QueryState>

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
              Remove from team
            </Button>
          )
        }
      >
        {member && (
          <div className="stack" style={{ '--gap': '24px' }}>
            <DetailList
              items={[
                ['Role', <StatusBadge key="r" status={member.role} />],
                ['Account', known(member) ? <StatusBadge key="s" status={member.user?.is_active ? 'active' : 'deactivated'} /> : '—'],
                ['Account ID', member.user_id],
                ['Member since', formatDate(member.created_at)],
                ['Last sign-in', !known(member) ? '—' : member.user?.last_login ? formatRelative(member.user.last_login) : 'Never'],
              ]}
            />
            {owner && member.role !== 'owner' && (
              <div className="field">
                <span className="field__label">Role</span>
                <SegmentedControl
                  label="Role"
                  value={member.role}
                  onChange={(next) => changeRole(member, next)}
                  options={[
                    { value: 'staff', label: 'Staff' },
                    { value: 'manager', label: 'Manager' },
                  ]}
                />
                <p className="field__hint">{ROLE_HELP[member.role]}</p>
              </div>
            )}
            <div>
              <h3 className="card__title" style={{ marginBottom: 8 }}>Recent activity</h3>
              {activity.length ? (
                activity.map((e) => (
                  <div key={e.id} className="list-row">
                    <span className="text-sm spacer">{e.action.replace(/_/g, ' ')}</span>
                    <span className="list-row__meta">{formatRelative(e.created_at)}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted">No recorded activity.</p>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {inviting && <InviteModal open onClose={() => setInviting(false)} onAdded={team.reload} rid={rid} />}
      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          const target = removing
          setRemoving(null)
          if (await attempt(() => gateway.removeMember(rid, target.id), { toast, success: `${fullName(target.user)} removed from the team` })) {
            setSelected(null)
            team.reload()
          }
        }}
        title={`Remove ${removing ? fullName(removing.user) : ''}?`}
        body={`They lose access to ${restaurant.name} immediately. Their past orders, payments and audit history are kept.`}
        confirmLabel="Remove member"
      />
    </>
  )
}
