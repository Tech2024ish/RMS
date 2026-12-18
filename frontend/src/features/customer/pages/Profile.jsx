import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Alert,
  Avatar,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Icon,
  Input,
  PasswordInput,
  ThemePicker,
  LanguagePicker,
  Tabs,
  rules,
  schema,
  useForm,
  useToast,
} from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { useCart } from '../../../context/AppContexts'
import { paymentMethodLabel } from '../../../data/selectors'
import { useT } from '../../../i18n/I18nProvider'
import { formatDate, formatDateTime, formatMoney, fullName } from '../../../utils/format'
import { CUISINES, cuisineLabel } from '../../shared/cuisines'
import { PHONE_PATTERN } from '../lib/cart'
import { EmailSetting, NotificationSettings, SignOutOthers, TwoFactorSettings } from '../../shared/AccountSecurity'

// Labels: account.guestNotify.<name> and <name>Hint.
const GUEST_NOTIFICATIONS = ['orders', 'bookings', 'offers']

export default function Profile() {
  const { db, user, actions } = useData()
  const { t, k } = useT('customer.profile')
  const navigate = useNavigate()
  const toast = useToast()
  const cart = useCart()
  const [tab, setTab] = useState('personal')
  const [saving, setSaving] = useState(false)
  const notifications = GUEST_NOTIFICATIONS.map((name) => ({ key: name, label: t(`account.guestNotify.${name}`), description: t(`account.guestNotify.${name}Hint`) }))
  const form = useForm(
    { first_name: user.first_name, last_name: user.last_name, phone: user.phone ?? '' },
    schema({
      first_name: rules.required(t('auth.fields.firstName')),
      phone: (v) => (v.trim() && !PHONE_PATTERN.test(v.trim()) ? t('validation.phoneInvalid') : ''),
    }),
  )
  const pw = useForm(
    { current_password: '', new_password: '', confirm: '' },
    schema({ current_password: rules.required(t('account.currentPassword')), new_password: rules.password, confirm: rules.matches('new_password') }),
  )

  const orderIds = new Set(db.orders.filter((o) => o.customer_id === user.id).map((o) => o.id))
  const payments = db.payments.filter((p) => orderIds.has(p.order_id)).sort((a, b) => b.created_at.localeCompare(a.created_at))
  const orderCount = orderIds.size
  const bookingCount = db.reservations.filter((r) => r.customer_id === user.id).length

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <div className="profile-head">
        <Avatar name={fullName(user)} size={64} />
        <div className="spacer">
          <h1 className="display" style={{ fontSize: 'var(--text-2xl)' }}>{fullName(user)}</h1>
          <p style={{ opacity: 0.8 }}>
            {user.email} · {k('memberSince', { date: formatDate(user.date_joined, { month: 'long', year: 'numeric' }) })}
          </p>
        </div>
        <div className="hide-mobile row" style={{ '--gap': '24px' }}>
          <div>
            <p className="stat__value" style={{ fontSize: 24 }}>{orderCount}</p>
            <p className="text-sm" style={{ opacity: 0.75 }}>{t('customer.tabs.orders')}</p>
          </div>
          <div>
            <p className="stat__value" style={{ fontSize: 24 }}>{bookingCount}</p>
            <p className="text-sm" style={{ opacity: 0.75 }}>{t('customer.tabs.bookings')}</p>
          </div>
          <div>
            <p className="stat__value" style={{ fontSize: 24 }}>{user.favorites?.length ?? 0}</p>
            <p className="text-sm" style={{ opacity: 0.75 }}>{t('customer.nav.favorites')}</p>
          </div>
        </div>
      </div>

      <div className="row row--wrap" style={{ '--gap': '8px' }}>
        <Link to="/eat/orders" className="chip">{t('customer.nav.orders')}</Link>
        <Link to="/eat/reservations" className="chip">{t('customer.nav.reservations')}</Link>
        <Link to="/eat/favorites" className="chip">{t('customer.nav.favorites')}</Link>
        <Link to="/#contact" className="chip">{t('customer.nav.help')}</Link>
      </div>

      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label={k('sections')}
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'personal', label: k('personal') },
              { value: 'payments', label: k('payments') },
              { value: 'notifications', label: t('account.notifications') },
              { value: 'account', label: k('accountSettings') },
            ]}
          />
        </div>
        <div style={{ padding: 20 }}>
          {tab === 'personal' && (
            <form
              className="form-grid form-grid--2"
              style={{ maxWidth: 640 }}
              noValidate
              onSubmit={form.handleSubmit(async (v) => {
                if (saving) return
                setSaving(true)
                await attempt(() => actions.updateProfile({ ...v, phone: v.phone.trim() }), { toast, setErrors: form.setErrors, success: k('saved') })
                setSaving(false)
              })}
            >
              <Field label={t('auth.fields.firstName')} required error={form.errors.first_name}>
                <Input autoComplete="given-name" {...form.bind('first_name')} />
              </Field>
              <Field label={t('auth.fields.lastName')}>
                <Input autoComplete="family-name" {...form.bind('last_name')} />
              </Field>
              <EmailSetting />
              <Field label={t('auth.fields.mobile')} error={form.errors.phone}>
                <Input type="tel" autoComplete="tel" {...form.bind('phone')} />
              </Field>
              <div className="span-2">
                <Button type="submit" loading={saving}>{t('ui.saveChanges')}</Button>
              </div>
            </form>
          )}
          {tab === 'personal' && <TasteSettings />}
          {tab === 'payments' && (
            <>
              <p className="text-sm text-muted" style={{ marginBottom: 12 }}>{k('paymentsIntro')}</p>
              <DataTable
                caption={k('payments')}
                rows={payments}
                empty={<EmptyState icon="card" title={k('noPayments')} />}
                columns={[
                  { key: 'created_at', header: t('customer.book.date'), primary: true, render: (p) => formatDateTime(p.created_at) },
                  { key: 'restaurant', header: t('admin.restaurants.col.restaurant'), render: (p) => db.restaurants.find((r) => r.id === p.restaurant_id)?.name },
                  { key: 'order', header: k('col.order'), render: (p) => <Link to={`/eat/orders/${p.order_id}`}>#{p.order_id}</Link> },
                  { key: 'method', header: k('col.method'), render: (p) => paymentMethodLabel(p.payment_method) },
                  {
                    key: 'amount',
                    header: k('col.amount'),
                    align: 'right',
                    render: (p) => (
                      <span className="price">
                        {formatMoney(p.amount, { currency: p.currency })}
                        {Number(p.refunded_amount) > 0 && <span className="text-xs text-muted"> ({k('refunded', { amount: formatMoney(p.refunded_amount, { currency: p.currency }) })})</span>}
                      </span>
                    ),
                  },
                ]}
              />
            </>
          )}
          {tab === 'notifications' && (
            <div style={{ maxWidth: 560 }}>
              <NotificationSettings options={notifications} />
            </div>
          )}
          {tab === 'account' && (
            <div className="dash-grid">
              <form
                className="stack"
                style={{ maxWidth: 420 }}
                noValidate
                onSubmit={pw.handleSubmit(async ({ confirm, ...v }) => (await attempt(() => actions.changePassword({ ...v, new_password_confirm: confirm }), { toast, setErrors: (e) => pw.setErrors({ ...e, confirm: e.new_password_confirm }), success: t('account.passwordChanged') })) && pw.reset())}
              >
                <h3 className="card__title">{t('account.changePassword')}</h3>
                {user.has_password === false && <Alert tone="info">{t('account.googleOnly')}</Alert>}
                <Field label={t('account.currentPassword')} required error={pw.errors.current_password}>
                  <PasswordInput {...pw.bind('current_password')} />
                </Field>
                <Field label={t('auth.fields.newPassword')} required error={pw.errors.new_password}>
                  <PasswordInput autoComplete="new-password" {...pw.bind('new_password')} />
                </Field>
                <Field label={t('account.confirmNewPassword')} required error={pw.errors.confirm}>
                  <PasswordInput autoComplete="new-password" {...pw.bind('confirm')} />
                </Field>
                <div>
                  <Button type="submit">{t('account.updatePassword')}</Button>
                </div>
              </form>
              <div className="stack">
                <h3 className="card__title">{t('account.twoFactor')}</h3>
                <TwoFactorSettings />
                <hr className="divider" />
                <h3 className="card__title">{t('account.sessions')}</h3>
                <p className="text-sm text-muted">{k('lastSignIn', { when: user.last_login ? formatDateTime(user.last_login) : '—' })}</p>
                <div>
                  <SignOutOthers />
                </div>
                <hr className="divider" />
                <h3 className="card__title">{t('account.appearance')}</h3>
                <ThemePicker />
                <LanguagePicker />
                <hr className="divider" />
                <Button
                  variant="secondary"
                  icon="logout"
                  onClick={() => {
                    cart.clear()
                    actions.logout()
                    navigate('/eat', { replace: true })
                  }}
                >
                  {t('common.signOut')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </div>
  )
}

/** Favourite cuisines, used to recommend restaurants on the home page. */
function TasteSettings() {
  const { user, actions } = useData()
  const { k } = useT('customer.profile')
  const toast = useToast()
  const [likes, setLikes] = useState(user.preferences?.cuisines ?? [])
  const toggle = (c) => setLikes((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]))
  return (
    <div className="stack" style={{ marginTop: 32, maxWidth: 640 }}>
      <h3 className="card__title">{k('cuisines')}</h3>
      <p className="text-sm text-muted">{k('cuisinesBody')}</p>
      <div className="choice-grid">
        {CUISINES.map(([c, icon]) => (
          <button key={c} type="button" className="choice" aria-pressed={likes.includes(c)} onClick={() => toggle(c)}>
            <Icon name={icon} />
            <span className="strong text-sm">{cuisineLabel(c)}</span>
          </button>
        ))}
      </div>
      <div>
        <Button variant="secondary" onClick={() => attempt(() => actions.savePreferences({ cuisines: likes }), { toast, success: k('cuisinesSaved') })}>
          {k('saveCuisines')}
        </Button>
      </div>
    </div>
  )
}
