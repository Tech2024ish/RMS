import { Alert, Card, Icon, PageHeader, StatusBadge } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'

/**
 * The three restaurant roles are fixed by the platform. This matrix documents
 * what each one can do so owners can choose the right role when adding people.
 */
// Mirrors backend/domain/restaurants/permissions.py; keep in step with config/permissions.js.
export const PERMISSIONS = [
  {
    area: 'Restaurant',
    rows: [
      ['View and edit restaurant profile and settings', true, false, false],
      ['Edit operating hours', true, false, false],
    ],
  },
  {
    area: 'Service',
    rows: [
      ['Create and view orders', true, true, true],
      ['Move orders through their statuses', true, true, true],
      ['Cancel orders and edit order notes', true, true, false],
      ['Create and view reservations', true, true, true],
      ['Confirm, move or cancel reservations', true, true, false],
      ['Record payments', true, true, true],
      ['View tables', true, true, true],
      ['Change table status', true, true, false],
    ],
  },
  {
    area: 'Setup',
    rows: [
      ['Add, edit and remove tables', true, true, false],
      ['Manage menu categories and dishes', true, false, false],
      ['Create and archive inventory items', true, true, false],
      ['Record stock movements', true, true, false],
    ],
  },
  {
    area: 'People & insights',
    rows: [
      ['View team members', true, true, false],
      ['Add and remove team members', true, false, false],
      ['Change member roles', true, false, false],
      ['View reports and analytics', true, true, false],
      ['Export CSV reports', true, true, false],
      ['View audit history', true, true, false],
    ],
  },
]

const ROLES = [
  { key: 'owner', title: 'Owner', body: 'Created the restaurant. Full control, including the menu, team and settings. One per restaurant.' },
  { key: 'manager', title: 'Manager', body: 'Runs day-to-day operations: tables, reservations, orders and inventory, and reads every report.' },
  { key: 'staff', title: 'Staff', body: 'Front of house and kitchen: takes orders, creates bookings and records payments. Views tables, menu and stock.' },
]

export function PermissionMatrix() {
  return (
    <div className="table-wrap">
      <table className="table matrix">
        <caption className="sr-only">Permissions by role</caption>
        <thead>
          <tr>
            <th scope="col">Permission</th>
            <th scope="col">Owner</th>
            <th scope="col">Manager</th>
            <th scope="col">Staff</th>
          </tr>
        </thead>
        {PERMISSIONS.map((group) => (
          <tbody key={group.area}>
            <tr>
              <th scope="rowgroup" colSpan={4} style={{ background: 'var(--color-surface)', color: 'var(--color-fg)', paddingTop: 20 }}>
                {group.area}
              </th>
            </tr>
            {group.rows.map(([label, ...allowed]) => (
              <tr key={label}>
                <td>{label}</td>
                {allowed.map((yes, i) => (
                  <td key={i}>
                    {yes ? <Icon name="check" className="check-yes" label="Allowed" style={{ margin: '0 auto' }} /> : <Icon name="minus" className="check-no" label="Not allowed" style={{ margin: '0 auto' }} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}

export default function Roles() {
  const { role } = useWorkspace()
  return (
    <>
      <PageHeader title="Roles & permissions" description="What each role can do in a restaurant. Assign roles from Staff & members." />
      <div className="grid grid--3" style={{ marginBottom: 24 }}>
        {ROLES.map((r) => (
          <Card key={r.key}>
            <div className="row row--between" style={{ marginBottom: 8 }}>
              <h2 className="card__title">{r.title}</h2>
              {role === r.key && <StatusBadge status="active" label="Your role" />}
            </div>
            <p className="text-sm text-muted">{r.body}</p>
          </Card>
        ))}
      </div>
      <Card flush title="Permission matrix" subtitle="Enforced by the platform on every request, not only hidden in the interface.">
        <div style={{ padding: 16 }}>
          <PermissionMatrix />
        </div>
      </Card>
      <div style={{ marginTop: 16 }}>
        <Alert tone="info">Roles are fixed so permissions stay consistent across every restaurant on RMS. Custom roles may be added in a future release.</Alert>
      </div>
    </>
  )
}
