import { useState } from 'react'
import { Alert, Button, Card, ConfirmDialog, DetailList, Field, Input, PageHeader, PageLoader, ThemePicker, LanguagePicker, Select, Switch, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatDateTime } from '../../../utils/format'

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

/** Fields of /admin/settings/ that differ between the draft and what is stored. */
const changed = (draft, saved) => Object.fromEntries(Object.entries(draft).filter(([k, v]) => String(v) !== String(saved[k])))

/** Platform-wide rules, stored by the API (GET/PATCH /admin/settings/) and audited. */
export function PlatformSettings() {
  const { db, actions } = useData()
  const toast = useToast()
  const saved = db.settings
  const [draft, setDraft] = useState(null)
  const [confirmMaintenance, setConfirmMaintenance] = useState(false)
  const [saving, setSaving] = useState(false)
  if (!saved) return <PageLoader label="Loading platform settings" />
  const s = { ...saved, ...draft }
  const set = (k, v) => setDraft((x) => ({ ...x, [k]: v }))
  const pending = draft ? changed(draft, saved) : {}

  const save = async (changes, success = ['Platform settings saved', 'Changes are recorded in the audit log.']) => {
    setSaving(true)
    const ok = await attempt(() => actions.savePlatformSettings(changes), { toast, success })
    setSaving(false)
    if (ok) setDraft((x) => (x ? Object.fromEntries(Object.entries(x).filter(([k]) => !(k in changes))) : x))
    return ok
  }

  return (
    <>
      <PageHeader
        title="Platform settings"
        description={`Rules that apply to every restaurant and user. Last changed ${formatDateTime(saved.updated_at)}.`}
        actions={
          <Button onClick={() => save({ ...pending, export_alert_threshold: Number(s.export_alert_threshold) })} loading={saving} disabled={!Object.keys(pending).length}>
            Save changes
          </Button>
        }
      />
      <div className="dash-grid">
        <div className="stack">
          <Card title="Registration">
            <Row title="Allow new business registrations" body="When off, people without a restaurant cannot open one. Existing owners can still add branches.">
              <Switch checked={s.allow_business_registrations} onChange={(v) => set('allow_business_registrations', v)} label="Allow new business registrations" />
            </Row>
            <Row title="Require review before listing" body="New restaurants stay hidden from guests until an administrator approves them.">
              <Switch checked={s.require_restaurant_review} onChange={(v) => set('require_restaurant_review', v)} label="Require review before listing" />
            </Row>
          </Card>
          <Card title="Security">
            <Row title="Export alert threshold" body="Raise a security event when one account downloads more than this many reports in a day.">
              <Input type="number" min="1" value={s.export_alert_threshold} onChange={(e) => set('export_alert_threshold', e.target.value)} style={{ width: 100 }} />
            </Row>
            <DetailList items={[['Access token lifetime', '15 minutes, renewed automatically (server configuration)']]} />
          </Card>
        </div>
        <Card title="Maintenance mode">
          <div className="stack">
            <Alert tone={saved.maintenance_mode ? 'danger' : 'info'}>
              {saved.maintenance_mode ? 'Maintenance mode is ON. Restaurants and guests cannot use RMS; administrators can.' : 'The platform is serving normally.'}
            </Alert>
            <Field label="Message shown to users" hint="Saved with the other changes, or when you start maintenance.">
              <Input value={s.maintenance_message} maxLength={300} onChange={(e) => set('maintenance_message', e.target.value)} />
            </Field>
            <Button
              variant={saved.maintenance_mode ? 'primary' : 'destructive'}
              loading={saving}
              onClick={() => (saved.maintenance_mode ? save({ maintenance_mode: false }, 'Maintenance ended') : setConfirmMaintenance(true))}
            >
              {saved.maintenance_mode ? 'End maintenance' : 'Start maintenance'}
            </Button>
          </div>
        </Card>
      </div>
      <ConfirmDialog
        open={confirmMaintenance}
        onClose={() => setConfirmMaintenance(false)}
        onConfirm={async () => {
          await save({ maintenance_mode: true, maintenance_message: s.maintenance_message }, 'Maintenance mode started')
          setConfirmMaintenance(false)
        }}
        title="Put the whole platform into maintenance?"
        body="Every restaurant stops taking orders and bookings through RMS until you end maintenance. Only do this during a planned window."
        confirmLabel="Start maintenance"
      />
    </>
  )
}

const CURRENCIES = ['USD', 'RWF', 'EUR', 'GBP', 'KES', 'UGX', 'TZS']
const TIME_ZONES = ['UTC', 'Africa/Kigali', 'Africa/Nairobi', 'Europe/London', 'Europe/Lisbon', 'America/New_York']

export function SystemPreferences() {
  const { db, actions } = useData()
  const toast = useToast()
  const settings = db.settings
  const save = (changes, message) => attempt(() => actions.savePlatformSettings(changes), { toast, success: message })
  return (
    <>
      <PageHeader title="System preferences" description="Console appearance and platform defaults." />
      <div className="dash-grid">
        <Card title="Console">
          <Row title="Theme" body="Applies to your console session.">
            <ThemePicker />
          </Row>
          <Row title="Language" body="Interface language on this device.">
            <LanguagePicker />
          </Row>
        </Card>
        <Card title="Platform defaults">
          {!settings ? (
            <p className="text-sm text-muted">Loading…</p>
          ) : (
            <>
              <Row title="Default currency" body="Shown where no restaurant is in view. Each restaurant sets its own.">
                <Select value={settings.default_currency} onChange={(e) => save({ default_currency: e.target.value }, 'Default currency saved')} style={{ width: 140 }}>
                  {[...new Set([settings.default_currency, ...CURRENCIES])].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Row>
              <Row title="Default time zone" body="For platform-level reports.">
                <Select value={settings.default_timezone} onChange={(e) => save({ default_timezone: e.target.value }, 'Default time zone saved')} style={{ width: 180 }}>
                  {[...new Set([settings.default_timezone, ...TIME_ZONES])].map((z) => (
                    <option key={z}>{z}</option>
                  ))}
                </Select>
              </Row>
            </>
          )}
        </Card>
      </div>
    </>
  )
}
