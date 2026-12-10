import { Alert, Card, Icon, PageHeader, StatusBadge } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { useT } from '../../../i18n/I18nProvider'
import { statusLabel } from '../../../components/ui'

/**
 * The three restaurant roles are fixed by the platform. This matrix documents
 * what each one can do so owners can choose the right role when adding people.
 */
// Mirrors backend/domain/restaurants/permissions.py; keep in step with config/permissions.js.
// Labels live under business.roles.areas.<area> and business.roles.perm.<key>.
export const PERMISSIONS = [
  {
    area: 'restaurant',
    rows: [
      ['editProfile', true, false, false],
      ['editHours', true, false, false],
    ],
  },
  {
    area: 'service',
    rows: [
      ['viewOrders', true, true, true],
      ['moveOrders', true, true, true],
      ['cancelOrders', true, true, false],
      ['viewReservations', true, true, true],
      ['manageReservations', true, true, false],
      ['recordPayments', true, true, true],
      ['viewTables', true, true, true],
      ['tableStatus', true, true, false],
    ],
  },
  {
    area: 'setup',
    rows: [
      ['manageTables', true, true, false],
      ['manageMenu', true, false, false],
      ['manageInventory', true, true, false],
      ['recordMovements', true, true, false],
    ],
  },
  {
    area: 'people',
    rows: [
      ['viewTeam', true, true, false],
      ['manageTeam', true, false, false],
      ['changeRoles', true, false, false],
      ['viewReports', true, true, false],
      ['exportReports', true, true, false],
      ['viewAudit', true, true, false],
    ],
  },
]

const ROLES = ['owner', 'manager', 'staff']

export function PermissionMatrix() {
  const { k } = useT('business.roles')
  return (
    <div className="table-wrap">
      <table className="table matrix">
        <caption className="sr-only">{k('byRole')}</caption>
        <thead>
          <tr>
            <th scope="col">{k('permission')}</th>
            {ROLES.map((r) => (
              <th key={r} scope="col">{statusLabel(r)}</th>
            ))}
          </tr>
        </thead>
        {PERMISSIONS.map((group) => (
          <tbody key={group.area}>
            <tr>
              <th scope="rowgroup" colSpan={4} style={{ background: 'var(--color-surface)', color: 'var(--color-fg)', paddingTop: 20 }}>
                {k(`areas.${group.area}`)}
              </th>
            </tr>
            {group.rows.map(([key, ...allowed]) => (
              <tr key={key}>
                <td>{k(`perm.${key}`)}</td>
                {allowed.map((yes, i) => (
                  <td key={i}>
                    {yes ? <Icon name="check" className="check-yes" label={k('allowed')} style={{ margin: '0 auto' }} /> : <Icon name="minus" className="check-no" label={k('notAllowed')} style={{ margin: '0 auto' }} />}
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
  const { k } = useT('business.roles')
  return (
    <>
      <PageHeader title={k('title')} description={k('description')} />
      <div className="grid grid--3" style={{ marginBottom: 24 }}>
        {ROLES.map((r) => (
          <Card key={r}>
            <div className="row row--between" style={{ marginBottom: 8 }}>
              <h2 className="card__title">{statusLabel(r)}</h2>
              {role === r && <StatusBadge status="active" label={k('yourRole')} />}
            </div>
            <p className="text-sm text-muted">{k(`about.${r}`)}</p>
          </Card>
        ))}
      </div>
      <Card flush title={k('matrix')} subtitle={k('matrixSubtitle')}>
        <div style={{ padding: 16 }}>
          <PermissionMatrix />
        </div>
      </Card>
      <div style={{ marginTop: 16 }}>
        <Alert tone="info">{k('fixed')}</Alert>
      </div>
    </>
  )
}
