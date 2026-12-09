import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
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
import { PAYMENT_METHODS } from '../../../data/selectors'
import { formatDate, formatDateTime, formatMoney, fullName } from '../../../utils/format'
import { CUISINES } from '../../shared/cuisines'
import { EmailSetting, NotificationSettings, SignOutOthers, TwoFactorSettings } from '../../shared/AccountSecurity'

const GUEST_NOTIFICATIONS = [
  { key: 'orders', label: 'Order updates', description: 'When your order is accepted, ready or cancelled.' },
  { key: 'bookings', label: 'Booking updates', description: 'When a restaurant confirms, changes or cancels your booking.' },
  { key: 'offers', label: 'News and offers', description: 'Occasional emails from restaurants you favourite.' },
]

export default function Profile() {
  const { db, user, actions } = useData()
  const navigate = useNavigate()
  const toast = useToast()
  const [tab, setTab] = useState('personal')
  const form = useForm(
    { first_name: user.first_name, last_name: user.last_name, phone: user.phone ?? '' },
    schema({ first_name: rules.required('First name') }),
  )
  const pw = useForm(
    { current_password: '', new_password: '' },
    schema({ current_password: rules.required('Current password'), new_password: rules.password }),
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
            {user.email} · member since {formatDate(user.date_joined, { month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div className="hide-mobile row" style={{ '--gap': '24px' }}>
          <div>
            <p className="stat__value" style={{ fontSize: 24 }}>{orderCount}</p>
            <p className="text-sm" style={{ opacity: 0.75 }}>Orders</p>
          </div>
          <div>
            <p className="stat__value" style={{ fontSize: 24 }}>{bookingCount}</p>
            <p className="text-sm" style={{ opacity: 0.75 }}>Bookings</p>
          </div>
          <div>
            <p className="stat__value" style={{ fontSize: 24 }}>{user.favorites?.length ?? 0}</p>
            <p className="text-sm" style={{ opacity: 0.75 }}>Favorites</p>
          </div>
        </div>
      </div>

      <div className="row row--wrap" style={{ '--gap': '8px' }}>
        <Link to="/eat/orders" className="chip">My orders</Link>
        <Link to="/eat/reservations" className="chip">Reservations</Link>
        <Link to="/eat/favorites" className="chip">Favorites</Link>
      </div>

      <Card flush>
        <div style={{ padding: '0 16px' }}>
          <Tabs
            label="Profile sections"
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'personal', label: 'Personal information' },
              { value: 'payments', label: 'Payment records' },
              { value: 'notifications', label: 'Notifications' },
              { value: 'account', label: 'Account settings' },
            ]}
          />
        </div>
        <div style={{ padding: 20 }}>
          {tab === 'personal' && (
            <form className="form-grid form-grid--2" style={{ maxWidth: 640 }} noValidate onSubmit={form.handleSubmit((v) => attempt(() => actions.updateProfile(v), { toast, setErrors: form.setErrors, success: 'Profile saved' }))}>
              <Field label="First name" required error={form.errors.first_name}>
                <Input autoComplete="given-name" {...form.bind('first_name')} />
              </Field>
              <Field label="Last name">
                <Input autoComplete="family-name" {...form.bind('last_name')} />
              </Field>
              <EmailSetting />
              <Field label="Mobile number" error={form.errors.phone}>
                <Input type="tel" autoComplete="tel" {...form.bind('phone')} />
              </Field>
              <div className="span-2">
                <Button type="submit">Save changes</Button>
              </div>
            </form>
          )}
          {tab === 'personal' && <TasteSettings />}
          {tab === 'payments' && (
            <>
              <p className="text-sm text-muted" style={{ marginBottom: 12 }}>Payments restaurants have recorded for your orders, including any refunds. Payments are made at the restaurant.</p>
              <DataTable
                caption="Payment records"
                rows={payments}
                empty={<EmptyState icon="card" title="No payment records yet" />}
                columns={[
                  { key: 'created_at', header: 'Date', primary: true, render: (p) => formatDateTime(p.created_at) },
                  { key: 'restaurant', header: 'Restaurant', render: (p) => db.restaurants.find((r) => r.id === p.restaurant_id)?.name },
                  { key: 'order', header: 'Order', render: (p) => <Link to={`/eat/orders/${p.order_id}`}>#{p.order_id}</Link> },
                  { key: 'method', header: 'Method', render: (p) => PAYMENT_METHODS.find((m) => m.value === p.payment_method)?.label },
                  {
                    key: 'amount',
                    header: 'Amount',
                    align: 'right',
                    render: (p) => (
                      <span className="price">
                        {formatMoney(p.amount, { currency: p.currency })}
                        {Number(p.refunded_amount) > 0 && <span className="text-xs text-muted"> ({formatMoney(p.refunded_amount, { currency: p.currency })} refunded)</span>}
                      </span>
                    ),
                  },
                ]}
              />
            </>
          )}
          {tab === 'notifications' && (
            <div style={{ maxWidth: 560 }}>
              <NotificationSettings options={GUEST_NOTIFICATIONS} />
            </div>
          )}
          {tab === 'account' && (
            <div className="dash-grid">
              <form
                className="stack"
                style={{ maxWidth: 420 }}
                noValidate
                onSubmit={pw.handleSubmit(async (v) => (await attempt(() => actions.changePassword(v), { toast, setErrors: pw.setErrors, success: 'Password changed' })) && pw.reset())}
              >
                <h3 className="card__title">Change password</h3>
                <Field label="Current password" required error={pw.errors.current_password}>
                  <PasswordInput {...pw.bind('current_password')} />
                </Field>
                <Field label="New password" required error={pw.errors.new_password}>
                  <PasswordInput autoComplete="new-password" {...pw.bind('new_password')} />
                </Field>
                <div>
                  <Button type="submit">Update password</Button>
                </div>
              </form>
              <div className="stack">
                <h3 className="card__title">Two-step verification</h3>
                <TwoFactorSettings />
                <hr className="divider" />
                <h3 className="card__title">Sessions</h3>
                <p className="text-sm text-muted">Last sign-in {user.last_login ? formatDateTime(user.last_login) : '—'}</p>
                <div>
                  <SignOutOthers />
                </div>
                <hr className="divider" />
                <h3 className="card__title">Appearance</h3>
                <ThemePicker />
                <LanguagePicker />
                <hr className="divider" />
                <Button
                  variant="secondary"
                  icon="logout"
                  onClick={() => {
                    actions.logout()
                    navigate('/eat')
                  }}
                >
                  Sign out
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
  const toast = useToast()
  const [likes, setLikes] = useState(user.preferences?.cuisines ?? [])
  const toggle = (c) => setLikes((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]))
  return (
    <div className="stack" style={{ marginTop: 32, maxWidth: 640 }}>
      <h3 className="card__title">Favourite cuisines</h3>
      <p className="text-sm text-muted">We use these to recommend restaurants.</p>
      <div className="choice-grid">
        {CUISINES.map(([c, icon]) => (
          <button key={c} type="button" className="choice" aria-pressed={likes.includes(c)} onClick={() => toggle(c)}>
            <Icon name={icon} />
            <span className="strong text-sm">{c}</span>
          </button>
        ))}
      </div>
      <div>
        <Button variant="secondary" onClick={() => attempt(() => actions.savePreferences({ cuisines: likes }), { toast, success: 'Favourite cuisines saved' })}>
          Save cuisines
        </Button>
      </div>
    </div>
  )
}
