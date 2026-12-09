import { useState } from 'react'
import { Alert, Button, Card, Input, PageHeader, Switch, useToast } from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { API_MODE } from '../../../api/config'

export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export const DEFAULT_HOURS = DAYS.map((day, i) => ({ day, open: i < 6, from: '12:00', to: i >= 4 ? '23:30' : '22:30' }))

/** Reusable weekly hours editor, also used by onboarding. */
export function HoursEditor({ hours, onChange, disabled }) {
  const update = (index, patch) => onChange(hours.map((h, i) => (i === index ? { ...h, ...patch } : h)))
  return (
    <div>
      {hours.map((h, i) => (
        <div key={h.day} className="hours-row">
          <span className="strong text-sm">{h.day}</span>
          <Switch checked={h.open} onChange={(open) => update(i, { open })} label={`Open on ${h.day}`} disabled={disabled} />
          {h.open ? (
            <div className="hours-row__times">
              <Input type="time" aria-label={`${h.day} opening time`} value={h.from} onChange={(e) => update(i, { from: e.target.value })} disabled={disabled} />
              <span className="text-subtle">–</span>
              <Input type="time" aria-label={`${h.day} closing time`} value={h.to} onChange={(e) => update(i, { to: e.target.value })} disabled={disabled} />
            </div>
          ) : (
            <span className="text-sm text-subtle">Closed</span>
          )}
        </div>
      ))}
    </div>
  )
}

export default function OperatingHours() {
  const { actions } = useData()
  const { restaurant, allowed } = useWorkspace()
  const toast = useToast()
  const [hours, setHours] = useState(restaurant.settings?.hours ?? DEFAULT_HOURS)
  // The API has no operating hours yet: the schedule is shown, but cannot be saved.
  const editable = allowed('editRestaurant') && !API_MODE

  const invalid = hours.find((h) => h.open && h.to <= h.from && h.to !== '00:00')

  const save = () =>
    attempt(() => actions.updateRestaurant(restaurant.id, { settings: { ...restaurant.settings, hours } }), {
      toast,
      success: ['Opening hours saved', 'Guests see the new hours on your listing.'],
    })

  return (
    <>
      <PageHeader title="Operating hours" description="When guests can book a table and place orders." />
      <div className="dash-grid">
        <Card
          title="Weekly schedule"
          footer={
            editable && (
              <div className="form-actions">
                <Button variant="secondary" onClick={() => setHours(DEFAULT_HOURS)}>
                  Reset to default
                </Button>
                <Button onClick={save} disabled={Boolean(invalid)}>
                  Save hours
                </Button>
              </div>
            )
          }
        >
          {API_MODE && (
            <div style={{ marginBottom: 12 }}>
              <Alert tone="info" title="Opening hours are not stored by RMS yet">
                This is the default schedule. You will be able to set your own hours once the platform supports them.
              </Alert>
            </div>
          )}
          {invalid && (
            <div style={{ marginBottom: 12 }}>
              <Alert tone="warning" title={`Check ${invalid.day}`}>
                Closing time must be after opening time.
              </Alert>
            </div>
          )}
          <HoursEditor hours={hours} onChange={setHours} disabled={!editable} />
        </Card>
        <Card title="How hours are used">
          <ul className="stack text-sm text-muted" style={{ '--gap': '10px' }}>
            <li>Online reservations are only offered inside opening hours.</li>
            <li>Your public listing shows today’s hours and whether you are open now.</li>
            <li>Staff can still record walk-in orders outside these hours.</li>
          </ul>
        </Card>
      </div>
    </>
  )
}
