import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Avatar,
  Button,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  Field,
  Input,
  PasswordInput,
  SegmentedControl,
  Tabs,
  rules,
  schema,
  useForm,
  useToast,
} from '../../../components/ui'
import { useTheme } from '../../../context/AppContexts'
import { attempt, useData } from '../../../data/store'
import { PAYMENT_METHODS } from '../../../data/selectors'
import { formatDate, formatDateTime, formatMoney, fullName } from '../../../utils/format'

export default function Profile() {
  const { db, user, actions } = useData()
  const { preference, setPreference } = useTheme()
  const navigate = useNavigate()
  const toast = useToast()
  const [tab, setTab] = useState('personal')
  const [prefs, setPrefs] = useState({ orders: true, bookings: true, offers: false })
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
            <form className="form-grid form-grid--2" style={{ maxWidth: 640 }} noValidate onSubmit={form.handleSubmit((v) => attempt(() => actions.updateProfile(v), { toast, success: 'Profile saved' }))}>
              <Field label="First name" required error={form.errors.first_name}>
                <Input autoComplete="given-name" {...form.bind('first_name')} />
              </Field>
              <Field label="Last name">
                <Input autoComplete="family-name" {...form.bind('last_name')} />
              </Field>
              <Field label="Email" hint="Contact support to change it.">
                <Input value={user.email} disabled />
              </Field>
              <Field label="Mobile number">
                <Input type="tel" autoComplete="tel" {...form.bind('phone')} />
              </Field>
              <div className="span-2">
                <Button type="submit">Save changes</Button>
              </div>
            </form>
          )}
          {tab === 'payments' && (
            <>
              <p className="text-sm text-muted" style={{ marginBottom: 12 }}>Payments restaurants have recorded for your orders. Payments are made at the restaurant.</p>
              <DataTable
                caption="Payment records"
                rows={payments}
                empty={<EmptyState icon="card" title="No payment records yet" />}
                columns={[
                  { key: 'created_at', header: 'Date', primary: true, render: (p) => formatDateTime(p.created_at) },
                  { key: 'restaurant', header: 'Restaurant', render: (p) => db.restaurants.find((r) => r.id === p.restaurant_id)?.name },
                  { key: 'order', header: 'Order', render: (p) => <Link to={`/eat/orders/${p.order_id}`}>#{p.order_id}</Link> },
                  { key: 'method', header: 'Method', render: (p) => PAYMENT_METHODS.find((m) => m.value === p.payment_method)?.label },
                  { key: 'amount', header: 'Amount', align: 'right', render: (p) => <span className="price">{formatMoney(p.amount)}</span> },
                ]}
              />
            </>
          )}
          {tab === 'notifications' && (
            <div className="stack" style={{ maxWidth: 560 }}>
              <Checkbox label="Order updates" description="When your order is accepted, ready or delayed." checked={prefs.orders} onChange={(e) => setPrefs((p) => ({ ...p, orders: e.target.checked }))} />
              <Checkbox label="Booking reminders" description="A reminder the day before and confirmation changes." checked={prefs.bookings} onChange={(e) => setPrefs((p) => ({ ...p, bookings: e.target.checked }))} />
              <Checkbox label="News and offers" description="Occasional emails from restaurants you favourite." checked={prefs.offers} onChange={(e) => setPrefs((p) => ({ ...p, offers: e.target.checked }))} />
              <div>
                <Button variant="secondary" onClick={() => toast.success('Notification preferences saved')}>Save preferences</Button>
              </div>
            </div>
          )}
          {tab === 'account' && (
            <div className="dash-grid">
              <form
                className="stack"
                style={{ maxWidth: 420 }}
                noValidate
                onSubmit={pw.handleSubmit((v) => attempt(() => actions.changePassword(v), { toast, setErrors: pw.setErrors, success: 'Password changed' }) && pw.reset())}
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
                <h3 className="card__title">Appearance</h3>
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
