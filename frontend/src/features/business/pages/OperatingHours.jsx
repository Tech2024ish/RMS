import { useState } from 'react'
import { Alert, Button, Card, Input, PageHeader, Switch, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { useT } from '../../../i18n/I18nProvider'
import { weekdayName } from '../../../utils/format'

// Stored keys stay English (settings.hours[].day); labels come from weekdayName(index).
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export const DEFAULT_HOURS = DAYS.map((day, i) => ({ day, open: i < 6, from: '12:00', to: i >= 4 ? '23:30' : '22:30' }))

/** Reusable weekly hours editor, also used by onboarding. */
export function HoursEditor({ hours, onChange, disabled }) {
  const { k } = useT('business.hours')
  const update = (index, patch) => onChange(hours.map((h, i) => (i === index ? { ...h, ...patch } : h)))
  const dayName = (h, i) => weekdayName(DAYS.includes(h.day) ? DAYS.indexOf(h.day) : i)
  return (
    <div>
      {hours.map((h, i) => (
        <div key={h.day} className="hours-row">
          <span className="strong text-sm">{dayName(h, i)}</span>
          <Switch checked={h.open} onChange={(open) => update(i, { open })} label={k('openOn', { day: dayName(h, i) })} disabled={disabled} />
          {h.open ? (
            <div className="hours-row__times">
              <Input type="time" aria-label={k('opening', { day: dayName(h, i) })} value={h.from} onChange={(e) => update(i, { from: e.target.value })} disabled={disabled} />
              <span className="text-subtle">–</span>
              <Input type="time" aria-label={k('closing', { day: dayName(h, i) })} value={h.to} onChange={(e) => update(i, { to: e.target.value })} disabled={disabled} />
            </div>
          ) : (
            <span className="text-sm text-subtle">{k('closed')}</span>
          )}
        </div>
      ))}
    </div>
  )
}

export default function OperatingHours() {
  const { actions } = useData()
  const { t, k } = useT('business.hours')
  const { restaurant, allowed } = useWorkspace()
  const toast = useToast()
  const [hours, setHours] = useState(restaurant.settings?.hours ?? DEFAULT_HOURS)
  const editable = allowed('editRestaurant')

  const invalid = hours.find((h) => h.open && h.to <= h.from && h.to !== '00:00')

  const save = () =>
    attempt(() => actions.updateRestaurant(restaurant.id, { settings: { ...restaurant.settings, hours } }), {
      toast,
      success: [k('saved'), k('savedBody')],
    })

  return (
    <>
      <PageHeader title={t('business.nav.hours')} description={k('description')} />
      <div className="dash-grid">
        <Card
          title={k('weekly')}
          footer={
            editable && (
              <div className="form-actions">
                <Button variant="secondary" onClick={() => setHours(DEFAULT_HOURS)}>
                  {k('reset')}
                </Button>
                <Button onClick={save} disabled={Boolean(invalid)}>
                  {k('save')}
                </Button>
              </div>
            )
          }
        >
          {invalid && (
            <div style={{ marginBottom: 12 }}>
              <Alert tone="warning" title={k('check', { day: weekdayName(Math.max(0, DAYS.indexOf(invalid.day))) })}>
                {k('closingAfter')}
              </Alert>
            </div>
          )}
          <HoursEditor hours={hours} onChange={setHours} disabled={!editable} />
        </Card>
        <Card title={k('howUsed')}>
          <ul className="stack text-sm text-muted" style={{ '--gap': '10px' }}>
            <li>{k('use1')}</li>
            <li>{k('use2')}</li>
            <li>{k('use3')}</li>
          </ul>
        </Card>
      </div>
    </>
  )
}
