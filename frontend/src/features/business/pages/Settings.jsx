import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Alert,
  Button,
  Card,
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
import { useI18n, useT } from '../../../i18n/I18nProvider'
import { attempt, useData } from '../../../data/store'
import { formatDate, formatRelative } from '../../../utils/format'
import { EmailSetting, NotificationSettings, SignOutOthers, TwoFactorSettings } from '../../shared/AccountSecurity'

const TEAM_NOTIFICATIONS = ['orders', 'reservations', 'stock', 'digest']
const SITTINGS = ['60', '90', '120', '150', '180']
const LATE_AFTER = ['15', '30', '45']

const CURRENCIES = ['RWF', 'USD', 'EUR', 'GBP', 'KES', 'UGX', 'TZS']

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
  const { actions } = useData()
  const { t, k } = useT('business.settings')
  const { restaurant, can } = useWorkspace()
  const toast = useToast()
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(false)
  const settings = restaurant.settings ?? {}
  const owner = can('owner')
  const update = (patch, message) => attempt(() => actions.updateRestaurant(restaurant.id, { settings: { ...settings, ...patch } }), { toast, success: message })

  return (
    <>
      <PageHeader title={k('title')} description={k('description')} />
      <div className="dash-grid">
        <div className="stack">
          <Card title={t('business.nav.reservations')}>
            <SettingRow title={k('onlineReservations')} body={k('onlineReservationsBody')}>
              <Switch
                checked={restaurant.listing?.accepts_reservations ?? true}
                label={k('onlineReservations')}
                disabled={!owner}
                onChange={(v) => attempt(() => actions.updateRestaurant(restaurant.id, { listing: { ...restaurant.listing, accepts_reservations: v } }), { toast, success: v ? k('bookingOn') : k('bookingOff') })}
              />
            </SettingRow>
            <SettingRow title={k('sitting')} body={k('sittingBody')}>
              <Select value={settings.sitting ?? '120'} disabled={!owner} onChange={(e) => update({ sitting: e.target.value }, k('sittingUpdated'))} style={{ width: 140 }}>
                {SITTINGS.map((m) => (
                  <option key={m} value={m}>
                    {k(`duration.${m}`)}
                  </option>
                ))}
              </Select>
            </SettingRow>
            <SettingRow title={k('autoConfirm')} body={k('autoConfirmBody')}>
              <Switch checked={Boolean(settings.autoConfirm)} label={k('autoConfirm')} disabled={!owner} onChange={(v) => update({ autoConfirm: v }, k('saved'))} />
            </SettingRow>
          </Card>
          <Card title={t('business.nav.orders')}>
            <SettingRow title={k('onlineOrders')} body={k('onlineOrdersBody')}>
              <Switch checked={settings.onlineOrders ?? true} label={k('onlineOrders')} disabled={!owner} onChange={(v) => update({ onlineOrders: v }, k('saved'))} />
            </SettingRow>
            <SettingRow title={k('lateAlert')} body={k('lateAlertBody')}>
              <Select value={settings.lateAfter ?? '30'} disabled={!owner} onChange={(e) => update({ lateAfter: e.target.value }, k('saved'))} style={{ width: 140 }}>
                {LATE_AFTER.map((m) => (
                  <option key={m} value={m}>
                    {k('minutes', { count: Number(m) })}
                  </option>
                ))}
              </Select>
            </SettingRow>
          </Card>
        </div>
        <div className="stack">
          <Card title={k('regional')}>
            <SettingRow title={k('currency')} body={k('currencyBody')}>
              <Select
                value={restaurant.currency ?? 'USD'}
                disabled={!owner}
                onChange={(e) => attempt(() => actions.updateRestaurant(restaurant.id, { currency: e.target.value }), { toast, success: k('currencyUpdated') })}
                style={{ width: 140 }}
              >
                {[...new Set([restaurant.currency ?? 'USD', ...CURRENCIES])].map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </SettingRow>
            <DetailList
              items={[
                [k('timeZone'), Intl.DateTimeFormat().resolvedOptions().timeZone],
                [k('dateFormat'), formatDate(new Date())],
              ]}
            />
          </Card>
          {owner && (
            <Card title={k('availability')} subtitle={k('availabilitySubtitle')}>
              <div className="stack">
                <Alert tone={restaurant.is_active ? 'info' : 'warning'}>
                  {restaurant.is_active ? k('open') : k('paused')}
                </Alert>
                <Button variant={restaurant.is_active ? 'destructive' : 'primary'} onClick={() => (restaurant.is_active ? setConfirm(true) : attempt(() => actions.updateRestaurant(restaurant.id, { is_active: true }), { toast, success: k('reopened') }))}>
                  {restaurant.is_active ? k('pause') : k('reopen')}
                </Button>
                <Button variant="ghost" onClick={() => navigate('/app/restaurant')}>
                  {k('editProfile')}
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
          attempt(() => actions.updateRestaurant(restaurant.id, { is_active: false }), { toast, success: k('pausedToast') })
          setConfirm(false)
        }}
        title={k('pauseTitle', { name: restaurant.name })}
        body={k('pauseBody')}
        confirmLabel={k('pause')}
      />
    </>
  )
}

export function AccountSettings() {
  const { user, actions } = useData()
  const { t } = useI18n()
  const toast = useToast()
  const form = useForm({ first_name: user.first_name, last_name: user.last_name, phone: user.phone ?? '' }, schema({ first_name: rules.required(t('auth.fields.firstName')) }))
  const save = form.handleSubmit(async (values) => attempt(() => actions.updateProfile(values), { toast, setErrors: form.setErrors, success: t('account.profileUpdated') }))
  const notifications = TEAM_NOTIFICATIONS.map((name) => ({ key: name, label: t(`account.notify.${name}`), description: t(`account.notify.${name}Hint`) }))
  return (
    <>
      <PageHeader title={t('business.nav.account')} description={t('account.teamDescription')} />
      <div className="dash-grid">
        <div className="stack">
          <Card title={t('account.profile')}>
            <form className="form-grid form-grid--2" onSubmit={save} noValidate>
              <Field label={t('auth.fields.firstName')} required error={form.errors.first_name}>
                <Input autoComplete="given-name" {...form.bind('first_name')} />
              </Field>
              <Field label={t('auth.fields.lastName')}>
                <Input autoComplete="family-name" {...form.bind('last_name')} />
              </Field>
              <Field label={t('auth.fields.phone')} error={form.errors.phone} className="span-2">
                <Input type="tel" autoComplete="tel" {...form.bind('phone')} />
              </Field>
              <EmailSetting />
              <div className="form-actions span-2">
                <Button type="submit">{t('account.saveProfile')}</Button>
              </div>
            </form>
          </Card>
          <Card title={t('account.notifications')} subtitle={t('account.notificationsSubtitle')}>
            <NotificationSettings options={notifications} />
          </Card>
        </div>
        <Card title={t('account.appearance')}>
          <div className="field">
            <span className="field__label">{t('prefs.theme')}</span>
            <ThemePicker />
            <p className="field__hint">{t('account.darkHint')}</p>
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
  const { user, actions } = useData()
  const { t } = useI18n()
  const toast = useToast()
  const form = useForm(
    { current_password: '', new_password: '', confirm: '' },
    schema({
      current_password: rules.required(t('account.currentPassword')),
      new_password: [rules.password, (v, all) => (v === all.current_password ? t('account.passwordReused') : '')],
      confirm: rules.matches('new_password'),
    }),
  )
  const submit = form.handleSubmit(async ({ current_password, new_password, confirm }) => {
    const ok = await attempt(() => actions.changePassword({ current_password, new_password, new_password_confirm: confirm }), { toast, setErrors: (e) => form.setErrors({ ...e, confirm: e.new_password_confirm }), success: [t('account.passwordChanged'), t('account.passwordChangedBody')] })
    if (ok) form.reset()
  })
  return (
    <>
      <PageHeader title={t('business.nav.security')} description={t('account.securityDescription')} />
      <div className="dash-grid">
        <Card title={t('account.changePassword')}>
          <form className="form-grid" onSubmit={submit} noValidate style={{ maxWidth: 440 }}>
            {user?.has_password === false && <Alert tone="info">{t('account.googleOnly')}</Alert>}
            <Field label={t('account.currentPassword')} required error={form.errors.current_password}>
              <PasswordInput {...form.bind('current_password')} />
            </Field>
            <Field label={t('auth.fields.newPassword')} required error={form.errors.new_password} hint={t('auth.fields.passwordHint')}>
              <PasswordInput autoComplete="new-password" {...form.bind('new_password')} />
            </Field>
            <Field label={t('account.confirmNewPassword')} required error={form.errors.confirm}>
              <PasswordInput autoComplete="new-password" {...form.bind('confirm')} />
            </Field>
            <div>
              <Button type="submit">{t('account.updatePassword')}</Button>
            </div>
          </form>
        </Card>
        <div className="stack">
          <Card title={t('account.sessions')}>
            <DetailList
              items={[
                [t('account.thisDevice'), t('account.activeNow')],
                [t('business.team.lastSignIn'), user.last_login ? formatRelative(user.last_login) : '—'],
                [t('account.created'), formatDate(user.date_joined)],
                [t('account.sessionLength'), t('account.sessionLengthValue')],
              ]}
            />
            <div style={{ marginTop: 16 }}>
              <SignOutOthers />
            </div>
          </Card>
          <Card title={t('account.twoFactor')} subtitle={t('account.twoFactorSubtitle')}>
            <TwoFactorSettings />
          </Card>
        </div>
      </div>
    </>
  )
}
