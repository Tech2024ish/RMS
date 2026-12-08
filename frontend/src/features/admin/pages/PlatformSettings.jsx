import { useState } from 'react'
import { Alert, Button, Card, ConfirmDialog, Field, Input, PageHeader, SegmentedControl, Select, Switch, useToast } from '../../../components/ui'
import { useTheme } from '../../../context/AppContexts'
import { useData } from '../../../data/store'

function Row({ title, body, children }) {
  return (
    <div className="list-row" style={{ alignItems: 'flex-start' }}>
      <div className="spacer">
        <p className="list-row__title">{title}</p>
        <p className="text-sm text-muted">{body}</p>
      </div>
      {children}
    </div>
  )
}

export function PlatformSettings() {
  const toast = useToast()
  const [s, setS] = useState({ registrations: true, review: true, maintenance: false, session: '15', exports: '50' })
  const [confirmMaintenance, setConfirmMaintenance] = useState(false)
  const set = (k, v) => setS((x) => ({ ...x, [k]: v }))
  return (
    <>
      <PageHeader title="Platform settings" description="Rules that apply to every restaurant and user." actions={<Button onClick={() => toast.success('Platform settings saved', 'Changes are recorded in the audit log.')}>Save changes</Button>} />
      <div className="dash-grid">
        <div className="stack">
          <Card title="Registration">
            <Row title="Allow new business registrations" body="When off, the Get started flow shows a waitlist instead.">
              <Switch checked={s.registrations} onChange={(v) => set('registrations', v)} label="Allow new business registrations" />
            </Row>
            <Row title="Require review before listing" body="New restaurants stay hidden from guests until an administrator approves them.">
              <Switch checked={s.review} onChange={(v) => set('review', v)} label="Require review before listing" />
            </Row>
          </Card>
          <Card title="Security">
            <Row title="Access token lifetime" body="How long a sign-in token lasts before it is silently refreshed.">
              <Select value={s.session} onChange={(e) => set('session', e.target.value)} style={{ width: 140 }}>
                <option value="5">5 minutes</option>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
              </Select>
            </Row>
            <Row title="Export alert threshold" body="Raise a security event when one account exports more than this many files in a day.">
              <Input type="number" value={s.exports} onChange={(e) => set('exports', e.target.value)} style={{ width: 100 }} />
            </Row>
          </Card>
        </div>
        <Card title="Maintenance mode">
          <div className="stack">
            <Alert tone={s.maintenance ? 'danger' : 'info'}>
              {s.maintenance ? 'Maintenance mode is ON. Restaurants and guests see a maintenance page.' : 'The platform is serving normally.'}
            </Alert>
            <Field label="Message shown to users">
              <Input defaultValue="We are upgrading RMS and will be back shortly." />
            </Field>
            <Button variant={s.maintenance ? 'primary' : 'destructive'} onClick={() => (s.maintenance ? set('maintenance', false) : setConfirmMaintenance(true))}>
              {s.maintenance ? 'End maintenance' : 'Start maintenance'}
            </Button>
          </div>
        </Card>
      </div>
      <ConfirmDialog
        open={confirmMaintenance}
        onClose={() => setConfirmMaintenance(false)}
        onConfirm={() => {
          set('maintenance', true)
          setConfirmMaintenance(false)
          toast.info('Maintenance mode started')
        }}
        title="Put the whole platform into maintenance?"
        body="Every restaurant stops taking orders and bookings through RMS until you end maintenance. Only do this during a planned window."
        confirmLabel="Start maintenance"
      />
    </>
  )
}

export function SystemPreferences() {
  const { actions } = useData()
  const { preference, setPreference } = useTheme()
  const toast = useToast()
  const [reset, setReset] = useState(false)
  return (
    <>
      <PageHeader title="System preferences" description="Defaults for the console and this demo environment." />
      <div className="dash-grid">
        <Card title="Console">
          <Row title="Theme" body="Applies to your console session.">
            <SegmentedControl
              label="Theme"
              value={preference}
              onChange={setPreference}
              options={[
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'system', label: 'System' },
              ]}
            />
          </Row>
          <Row title="Default currency" body="Used when restaurants do not set their own.">
            <Select defaultValue="USD" style={{ width: 140 }}>
              <option>USD</option>
              <option>EUR</option>
              <option>GBP</option>
              <option>RWF</option>
            </Select>
          </Row>
          <Row title="Default time zone" body="For platform-level reports.">
            <Select defaultValue="UTC" style={{ width: 180 }}>
              <option>UTC</option>
              <option>Europe/Lisbon</option>
              <option>Africa/Kigali</option>
            </Select>
          </Row>
        </Card>
        <Card title="Demo data">
          <div className="stack">
            <p className="text-sm text-muted">This frontend runs on generated demo data until the API is connected. Resetting restores the original restaurants, orders and accounts.</p>
            <Button variant="secondary" icon="refresh" onClick={() => setReset(true)}>
              Reset demo data
            </Button>
          </div>
        </Card>
      </div>
      <ConfirmDialog
        open={reset}
        onClose={() => setReset(false)}
        onConfirm={() => {
          actions.resetDemo()
          setReset(false)
          toast.success('Demo data reset')
        }}
        title="Reset all demo data?"
        body="Everything created in this browser (orders, bookings, dishes, team changes) is replaced with the original demo data."
        confirmLabel="Reset data"
      />
    </>
  )
}
