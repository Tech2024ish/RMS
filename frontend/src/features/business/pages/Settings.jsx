import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DetailList,
  Field,
  Input,
  PageHeader,
  PasswordInput,
  ThemePicker,
  LanguagePicker,
  Select,
  Switch,
  rules,
  schema,
  useForm,
  useToast,
} from '../../../components/ui'
import { useWorkspace } from '../../../context/AppContexts'
import { useI18n } from '../../../i18n/I18nProvider'
import { attempt, useData } from '../../../data/store'
import { useGateway } from '../../../data/gateway'
import { API_MODE } from '../../../api/config'
import { formatDate, formatRelative } from '../../../utils/format'
import { useSubmit } from '../../../utils/useAsync'

function SettingRow({ title, body, children }) {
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

export function RestaurantSettings() {
  const gateway = useGateway()
  const { restaurant, can, refresh } = useWorkspace()
  const toast = useToast()
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(false)
  const settings = restaurant.settings ?? {}
  const owner = can('owner')
  // Service preferences have no API yet: shown, but only editable in demo mode.
  const editable = owner && !API_MODE
  const update = (patch, message) => attempt(() => gateway.updateRestaurant(restaurant.id, { settings: { ...settings, ...patch } }), { toast, success: message })
  const setActive = async (is_active, message) => {
    if (await attempt(() => gateway.updateRestaurant(restaurant.id, { is_active }), { toast, success: message })) refresh()
  }

  return (
    <>
      <PageHeader title="Restaurant settings" description="Service rules and preferences for this location." />
      {API_MODE && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="info" title="Service preferences are not stored by RMS yet">
            Reservations and orders follow the platform defaults for now. Pausing the restaurant works as usual.
          </Alert>
        </div>
      )}
      <div className="dash-grid">
        <div className="stack">
          <Card title="Reservations">
            <SettingRow title="Accept online reservations" body="Guests can book tables from your public page.">
              <Switch
                checked={restaurant.listing?.accepts_reservations ?? true}
                label="Accept online reservations"
                disabled={!editable}
                onChange={(v) => attempt(() => gateway.updateRestaurant(restaurant.id, { listing: { ...restaurant.listing, accepts_reservations: v } }), { toast, success: v ? 'Online booking turned on' : 'Online booking turned off' })}
              />
            </SettingRow>
            <SettingRow title="Default sitting length" body="How long a table is held for each booking.">
              <Select value={settings.sitting ?? '120'} disabled={!editable} onChange={(e) => update({ sitting: e.target.value }, 'Sitting length updated')} style={{ width: 140 }}>
                <option value="90">90 minutes</option>
                <option value="120">2 hours</option>
                <option value="150">2.5 hours</option>
              </Select>
            </SettingRow>
            <SettingRow title="Confirm bookings automatically" body="Otherwise new bookings wait as pending until staff confirm them.">
              <Switch checked={Boolean(settings.autoConfirm)} label="Confirm bookings automatically" disabled={!editable} onChange={(v) => update({ autoConfirm: v }, 'Preference saved')} />
            </SettingRow>
          </Card>
          <Card title="Orders">
            <SettingRow title="Accept online orders" body="Guests can order from your menu for pickup.">
              <Switch checked={settings.onlineOrders ?? true} label="Accept online orders" disabled={!editable} onChange={(v) => update({ onlineOrders: v }, 'Preference saved')} />
            </SettingRow>
            <SettingRow title="Late-order alert" body="Highlight tickets that have waited longer than this.">
              <Select value={settings.lateAfter ?? '30'} disabled={!editable} onChange={(e) => update({ lateAfter: e.target.value }, 'Preference saved')} style={{ width: 140 }}>
                <option value="15">15 minutes</option>
                <option value="30">30 minutes</option>
                <option value="45">45 minutes</option>
              </Select>
            </SettingRow>
          </Card>
        </div>
        <div className="stack">
          <Card title="Regional">
            <DetailList
              items={[
                ['Currency', 'USD ($)'],
                ['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone],
                ['Date format', 'Month day, year'],
              ]}
            />
          </Card>
          {owner && (
            <Card title="Availability" subtitle="Temporarily stop accepting guests at this restaurant.">
              <div className="stack">
                <Alert tone={restaurant.is_active ? 'info' : 'warning'}>
                  {restaurant.is_active ? 'This restaurant is open to guests.' : 'This restaurant is paused. Guests cannot find, book or order.'}
                </Alert>
                <Button variant={restaurant.is_active ? 'destructive' : 'primary'} onClick={() => (restaurant.is_active ? setConfirm(true) : setActive(true, 'Restaurant reopened'))}>
                  {restaurant.is_active ? 'Pause restaurant' : 'Reopen restaurant'}
                </Button>
                <Button variant="ghost" onClick={() => navigate('/app/restaurant')}>
                  Edit restaurant profile
                </Button>
              </div>
            </Card>
          )}
        </div>
      </div>
      <ConfirmDialog
        open={confirm}
        tone="warning"
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false)
          setActive(false, 'Restaurant paused')
        }}
        title={`Pause ${restaurant.name}?`}
        body="Your public listing is hidden and guests cannot book or order until you reopen. Your team can still sign in and existing data is kept."
        confirmLabel="Pause restaurant"
      />
    </>
  )
}

export function AccountSettings() {
  const { user, actions } = useData()
  const { t } = useI18n()
  const toast = useToast()
  // GET /auth/me/ is read-only: names and preferences cannot be saved through the API yet.
  const readOnly = API_MODE
  const form = useForm({ first_name: user.first_name, last_name: user.last_name }, schema({ first_name: rules.required('First name') }))
  const [prefs, setPrefs] = useState({ orders: true, reservations: true, stock: true, digest: false })
  const save = form.handleSubmit((values) => attempt(() => actions.updateProfile(values), { toast, success: 'Profile updated' }))
  return (
    <>
      <PageHeader title="Account" description="Your personal details and preferences across every restaurant." />
      <div className="dash-grid">
        <div className="stack">
          <Card title="Profile">
            <form className="form-grid form-grid--2" onSubmit={save} noValidate>
              {readOnly && (
                <div className="span-2">
                  <Alert tone="info">Changing your name is not available yet. Your details are shown as RMS has them.</Alert>
                </div>
              )}
              <Field label="First name" required error={form.errors.first_name}>
                <Input autoComplete="given-name" {...form.bind('first_name')} disabled={readOnly} />
              </Field>
              <Field label="Last name">
                <Input autoComplete="family-name" {...form.bind('last_name')} disabled={readOnly} />
              </Field>
              <Field label="Email" hint="Contact support to change the email you sign in with." className="span-2">
                <Input value={user.email} disabled />
              </Field>
              {!readOnly && (
                <div className="form-actions span-2">
                  <Button type="submit">Save profile</Button>
                </div>
              )}
            </form>
          </Card>
          <Card title="Notifications" subtitle={readOnly ? 'Notification preferences are not stored by RMS yet.' : 'What we alert you about in the app and by email.'}>
            <div className="stack">
              <Checkbox label="New and pending orders" description="When an order is waiting for confirmation." checked={prefs.orders} onChange={(e) => setPrefs((p) => ({ ...p, orders: e.target.checked }))} />
              <Checkbox label="Reservation requests" description="When a guest books or cancels." checked={prefs.reservations} onChange={(e) => setPrefs((p) => ({ ...p, reservations: e.target.checked }))} />
              <Checkbox label="Low stock" description="When an item drops below a quarter of a full delivery." checked={prefs.stock} onChange={(e) => setPrefs((p) => ({ ...p, stock: e.target.checked }))} />
              <Checkbox label="Weekly performance digest" description="Every Monday morning, by email." checked={prefs.digest} onChange={(e) => setPrefs((p) => ({ ...p, digest: e.target.checked }))} />
              {!readOnly && (
                <div>
                  <Button variant="secondary" onClick={() => toast.success('Notification preferences saved')}>
                    Save preferences
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </div>
        <Card title="Appearance">
          <div className="field">
            <span className="field__label">{t('prefs.theme')}</span>
            <ThemePicker />
            <p className="field__hint">Dark mode is easier on the eyes during evening service.</p>
          </div>
          <div className="field" style={{ marginTop: 'var(--space-5)' }}>
            <span className="field__label">{t('prefs.language')}</span>
            <LanguagePicker />
          </div>
        </Card>
      </div>
    </>
  )
}

export function SecuritySettings() {
  const { user, actions, mode } = useData()
  const toast = useToast()
  const [signOutAll, setSignOutAll] = useState(false)
  const form = useForm(
    { current_password: '', new_password: '', confirm: '' },
    schema({
      current_password: rules.required('Current password'),
      new_password: [rules.password, (v, all) => (v === all.current_password ? 'Choose a password you have not used here.' : '')],
      confirm: (v, all) => (v !== all.new_password ? 'Passwords do not match.' : ''),
    }),
  )
  const [submit, saving] = useSubmit(
    form.handleSubmit(async ({ current_password, new_password }) => {
      // Against the API this also signs out: the password change revokes every session.
      const ok = await attempt(() => actions.changePassword({ current_password, new_password }), {
        toast,
        setErrors: form.setErrors,
        success: mode === 'api' ? ['Password changed', 'Sign in again with your new password.'] : ['Password changed', 'Use it next time you sign in.'],
      })
      if (ok) form.reset()
    }),
  )
  return (
    <>
      <PageHeader title="Security" description="Protect your account and every restaurant it can access." />
      <div className="dash-grid">
        <Card title="Change password">
          <form className="form-grid" onSubmit={submit} noValidate style={{ maxWidth: 440 }}>
            <Field label="Current password" required error={form.errors.current_password}>
              <PasswordInput {...form.bind('current_password')} />
            </Field>
            <Field label="New password" required error={form.errors.new_password} hint="At least 8 characters, with letters and numbers.">
              <PasswordInput autoComplete="new-password" {...form.bind('new_password')} />
            </Field>
            <Field label="Confirm new password" required error={form.errors.confirm}>
              <PasswordInput autoComplete="new-password" {...form.bind('confirm')} />
            </Field>
            <div>
              <Button type="submit" loading={saving}>
                Update password
              </Button>
            </div>
          </form>
        </Card>
        <div className="stack">
          <Card title="Sessions">
            <DetailList
              items={[
                ['This device', 'Active now'],
                ['Last sign-in', user.last_login ? formatRelative(user.last_login) : '—'],
                ['Account created', formatDate(user.date_joined)],
                ['Session length', '15-minute access, renewed automatically'],
              ]}
            />
            <div style={{ marginTop: 16 }}>
              {/* No API for this yet; changing the password signs out every session. */}
              <Button variant="secondary" onClick={() => setSignOutAll(true)} disabled={mode === 'api'}>
                Sign out other sessions
              </Button>
              {mode === 'api' && <p className="field__hint">Not available yet. Changing your password signs out every other session.</p>}
            </div>
          </Card>
          <Card title="Two-step verification" subtitle="Coming soon">
            <p className="text-sm text-muted">Add a code from an authenticator app when you sign in. Available once the authentication service supports it.</p>
          </Card>
        </div>
      </div>
      <ConfirmDialog
        open={signOutAll}
        tone="warning"
        onClose={() => setSignOutAll(false)}
        onConfirm={() => {
          setSignOutAll(false)
          toast.success('Other sessions signed out')
        }}
        title="Sign out everywhere else?"
        body="Any other browser or device signed in to your account will need to sign in again."
        confirmLabel="Sign out others"
      />
    </>
  )
}
