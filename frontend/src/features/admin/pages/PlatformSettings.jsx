import { useState } from 'react'
import { Alert, Button, Card, ConfirmDialog, DetailList, Field, Input, PageHeader, PageLoader, ThemePicker, LanguagePicker, Select, Switch, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatDateTime } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'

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
  const { t, k } = useT('admin.settings')
  const toast = useToast()
  const saved = db.settings
  const [draft, setDraft] = useState(null)
  const [confirmMaintenance, setConfirmMaintenance] = useState(false)
  const [saving, setSaving] = useState(false)
  if (!saved) return <PageLoader label={k('loading')} />
  const s = { ...saved, ...draft }
  const set = (field, v) => setDraft((x) => ({ ...x, [field]: v }))
  const pending = draft ? changed(draft, saved) : {}

  const save = async (changes, success = [k('saved'), k('savedBody')]) => {
    setSaving(true)
    const ok = await attempt(() => actions.savePlatformSettings(changes), { toast, success })
    setSaving(false)
    if (ok) setDraft((x) => (x ? Object.fromEntries(Object.entries(x).filter(([field]) => !(field in changes))) : x))
    return ok
  }

  return (
    <>
      <PageHeader
        title={k('title')}
        description={k('description', { when: formatDateTime(saved.updated_at) })}
        actions={
          <Button onClick={() => save({ ...pending, export_alert_threshold: Number(s.export_alert_threshold) })} loading={saving} disabled={!Object.keys(pending).length}>
            {t('ui.saveChanges')}
          </Button>
        }
      />
      <div className="dash-grid">
        <div className="stack">
          <Card title={k('registration')}>
            <Row title={k('allowBusiness')} body={k('allowBusinessBody')}>
              <Switch checked={s.allow_business_registrations} onChange={(v) => set('allow_business_registrations', v)} label={k('allowBusiness')} />
            </Row>
            <Row title={k('requireReview')} body={k('requireReviewBody')}>
              <Switch checked={s.require_restaurant_review} onChange={(v) => set('require_restaurant_review', v)} label={k('requireReview')} />
            </Row>
          </Card>
          <Card title={t('business.nav.security')}>
            <Row title={k('exportThreshold')} body={k('exportThresholdBody')}>
              <Input type="number" min="1" value={s.export_alert_threshold} onChange={(e) => set('export_alert_threshold', e.target.value)} style={{ width: 100 }} />
            </Row>
            <DetailList items={[[k('tokenLifetime'), k('tokenLifetimeValue')]]} />
          </Card>
        </div>
        <Card title={k('maintenance')}>
          <div className="stack">
            <Alert tone={saved.maintenance_mode ? 'danger' : 'info'}>
              {saved.maintenance_mode ? k('maintenanceOn') : k('serving')}
            </Alert>
            <Field label={k('message')} hint={k('messageHint')}>
              <Input value={s.maintenance_message} maxLength={300} onChange={(e) => set('maintenance_message', e.target.value)} />
            </Field>
            <Button
              variant={saved.maintenance_mode ? 'primary' : 'destructive'}
              loading={saving}
              onClick={() => (saved.maintenance_mode ? save({ maintenance_mode: false }, k('ended')) : setConfirmMaintenance(true))}
            >
              {saved.maintenance_mode ? k('end') : k('start')}
            </Button>
          </div>
        </Card>
      </div>
      <ConfirmDialog
        open={confirmMaintenance}
        onClose={() => setConfirmMaintenance(false)}
        onConfirm={async () => {
          await save({ maintenance_mode: true, maintenance_message: s.maintenance_message }, k('started'))
          setConfirmMaintenance(false)
        }}
        title={k('startTitle')}
        body={k('startBody')}
        confirmLabel={k('start')}
      />
    </>
  )
}

const CURRENCIES = ['USD', 'RWF', 'EUR', 'GBP', 'KES', 'UGX', 'TZS']
const TIME_ZONES = ['UTC', 'Africa/Kigali', 'Africa/Nairobi', 'Europe/London', 'Europe/Lisbon', 'America/New_York']

export function SystemPreferences() {
  const { db, actions } = useData()
  const { t, k } = useT('admin.settings')
  const toast = useToast()
  const settings = db.settings
  const save = (changes, message) => attempt(() => actions.savePlatformSettings(changes), { toast, success: message })
  return (
    <>
      <PageHeader title={k('prefsTitle')} description={k('prefsDescription')} />
      <div className="dash-grid">
        <Card title={k('console')}>
          <Row title={t('prefs.theme')} body={k('themeBody')}>
            <ThemePicker />
          </Row>
          <Row title={t('prefs.language')} body={k('languageBody')}>
            <LanguagePicker />
          </Row>
        </Card>
        <Card title={k('defaults')}>
          {!settings ? (
            <p className="text-sm text-muted">{t('ui.loading')}</p>
          ) : (
            <>
              <Row title={k('defaultCurrency')} body={k('defaultCurrencyBody')}>
                <Select value={settings.default_currency} onChange={(e) => save({ default_currency: e.target.value }, k('currencySaved'))} style={{ width: 140 }}>
                  {[...new Set([settings.default_currency, ...CURRENCIES])].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Row>
              <Row title={k('defaultTimeZone')} body={k('defaultTimeZoneBody')}>
                <Select value={settings.default_timezone} onChange={(e) => save({ default_timezone: e.target.value }, k('timeZoneSaved'))} style={{ width: 180 }}>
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
