import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Checkbox, DetailList, Field, Icon, Input, PasswordInput, Select, Switch, Textarea, rules, schema, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { useGateway } from '../../../data/gateway'
import { API_MODE } from '../../../api/config'
import { cx } from '../../../utils/cx'
import { DEFAULT_HOURS, HoursEditor } from '../../business/pages/OperatingHours'
import { AuthLayout } from '../AuthLayout'

const TYPES = [
  ['Fine dining', 'wine', 'Tasting menus, sommelier service'],
  ['Casual dining', 'utensils', 'Table service, relaxed atmosphere'],
  ['Café & bakery', 'coffee', 'Counter service, all-day menu'],
  ['Quick service', 'zap', 'Fast turnaround, takeaway'],
  ['Bar & lounge', 'wine', 'Drinks-led with small plates'],
  ['Cloud kitchen', 'bag', 'Delivery and pickup only'],
]

const STEPS = [
  { key: 'account', title: 'Business account', intro: 'Create the account you will sign in with.' },
  { key: 'details', title: 'Restaurant details', intro: 'Tell guests who you are.' },
  { key: 'type', title: 'Restaurant type', intro: 'We tailor defaults to how you serve.' },
  { key: 'contact', title: 'Contact information', intro: 'How guests and RMS reach you.' },
  { key: 'location', title: 'Location', intro: 'Where guests will find you.' },
  { key: 'hours', title: 'Opening hours', intro: 'When you accept bookings and orders.' },
  { key: 'config', title: 'Initial setup', intro: 'A head start on tables and service.' },
  { key: 'review', title: 'Review & finish', intro: 'Check everything before you go live.' },
]

// Limits of the restaurant record in the API (backend/domain/restaurants/models.py).
const maxLength = (n) => (v) => (String(v ?? '').length > n ? `Use ${n} characters or fewer.` : '')
const fullAddress = (v) => [v.address, v.city, v.country].filter(Boolean).join(', ')

/** Collected for guests and settings, but not stored by the RMS API yet. */
const NOT_STORED_BY_API = 'cuisine, restaurant type, contact email, website, opening hours, online reservations and online orders'

const VALIDATORS = {
  account: schema({ first_name: rules.required('First name'), email: rules.email, password: rules.password, terms: (v) => (!v ? 'Please accept the terms.' : '') }),
  details: schema({ name: [rules.required('Restaurant name'), maxLength(150)], cuisine: rules.required('Cuisine') }),
  type: schema({ type: rules.required('Restaurant type') }),
  contact: schema({ phone: [rules.required('Phone'), (v) => (!/^[+\d][\d\s()-]{6,}$/.test(v) ? 'Enter a valid phone number.' : ''), maxLength(32)], contact_email: rules.email }),
  location: schema({
    address: [rules.required('Street address'), (v, all) => (fullAddress(all).length > 255 ? 'Keep the full address under 255 characters.' : '')],
    city: rules.required('City'),
    country: rules.required('Country'),
  }),
  hours: (v) => (v.hours.some((h) => h.open) ? {} : { hours: 'Open at least one day a week.' }),
  config: schema({ table_count: (v) => (Number(v) < 0 || Number(v) > 200 ? 'Between 0 and 200 tables.' : '') }),
  review: () => ({}),
}

/**
 * Restaurant accounts serve three roles. Only an owner creates a restaurant;
 * managers and staff create a personal account and are then added to the
 * restaurant by its owner, who assigns their role (see the Team page).
 */
const PATHS = [
  {
    key: 'owner',
    icon: 'crown',
    title: 'Open a restaurant',
    who: 'Owner',
    body: 'Create your account and set up your restaurant, tables and menu. You will be its owner and can invite your team.',
  },
  {
    key: 'team',
    icon: 'users',
    title: 'Join my restaurant’s team',
    who: 'Manager or staff',
    body: 'Create your account, then your owner adds you to the restaurant and gives you the manager or staff role.',
  },
  {
    key: 'guest',
    to: '/register',
    icon: 'utensils',
    title: 'Book tables and order food',
    who: 'Guest',
    body: 'Discover restaurants, reserve a table and order ahead. Guests use a separate account from restaurant teams.',
  },
]

function PathChooser() {
  return (
    <AuthLayout variant="business">
      <h1 className="auth__title">Create your RMS account</h1>
      <p className="auth__subtitle">How will you use RMS? This decides what we set up for you.</p>
      <div className="stack" style={{ '--gap': '12px', marginTop: 28 }}>
        {PATHS.map((p) => (
          <Link key={p.key} to={p.to ?? `/business/register?as=${p.key}`} className="choice choice--path">
            <span className="choice--path__icon">
              <Icon name={p.icon} size={22} />
            </span>
            <span className="spacer">
              <span className="text-xs text-subtle" style={{ display: 'block', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                {p.who}
              </span>
              <span className="strong" style={{ display: 'block' }}>{p.title}</span>
              <span className="text-sm text-muted" style={{ display: 'block', marginTop: 2 }}>{p.body}</span>
            </span>
            <Icon name="chevronRight" />
          </Link>
        ))}
      </div>
      <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>
        Already have an account? Sign in as{' '}
        <Link to="/business/sign-in" className="strong" style={{ color: 'var(--color-primary)' }}>restaurant team</Link> or{' '}
        <Link to="/sign-in" className="strong" style={{ color: 'var(--color-primary)' }}>guest</Link>
      </p>
    </AuthLayout>
  )
}

export function Onboarding() {
  const { session } = useData()
  const [params] = useSearchParams()
  const signedIn = session?.experience === 'business'
  // Signed-in business users reach this page only to add another restaurant.
  const path = signedIn ? 'owner' : params.get('as')
  if (path !== 'owner' && path !== 'team') return <PathChooser />
  return <Wizard key={path} path={path} signedIn={signedIn} />
}

function Wizard({ path, signedIn }) {
  const { user, actions, mode } = useData()
  const gateway = useGateway()
  const navigate = useNavigate()
  const toast = useToast()
  const joining = path === 'team'
  const steps = joining ? [{ key: 'account', title: 'Join your restaurant team', intro: 'Create the account you will sign in with. Use the email your owner knows you by.' }] : STEPS
  const [step, setStep] = useState(signedIn ? 1 : 0)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [values, setValues] = useState({
    first_name: '',
    last_name: '',
    email: '',
    password: '',
    terms: false,
    name: '',
    cuisine: '',
    description: '',
    type: '',
    phone: '',
    contact_email: user?.email ?? '',
    website: '',
    address: '',
    city: '',
    country: 'Portugal',
    hours: DEFAULT_HOURS,
    table_count: 12,
    accepts_reservations: true,
    online_orders: true,
    starter_menu: true,
  })
  const set = (name, value) => setValues((v) => ({ ...v, [name]: value }))
  const bind = (name) => ({ value: values[name], onChange: (e) => set(name, e.target.value) })
  const current = steps[step]

  const next = async () => {
    const found = VALIDATORS[current.key](values)
    setErrors(found)
    if (Object.keys(found).length) return
    if (current.key === 'account') {
      setSaving(true)
      const ok = await attempt(() => actions.register({ email: values.email, password: values.password, first_name: values.first_name, last_name: values.last_name, kind: 'business' }), { setErrors })
      setSaving(false)
      if (!ok) return
      if (joining) {
        toast.success('Account created', 'Share your email with your restaurant owner so they can add you to the team.')
        navigate('/app', { replace: true })
        return
      }
      setValues((v) => ({ ...v, contact_email: v.contact_email || v.email }))
    }
    if (current.key === 'review') return finish()
    setStep((s) => s + 1)
  }

  const finish = async () => {
    if (saving) return
    setSaving(true)
    if (mode === 'demo') await new Promise((resolve) => setTimeout(resolve, 700))
    const restaurant = await attempt(
      () =>
        gateway.createRestaurant({
          name: values.name,
          description: values.description,
          address: fullAddress(values),
          phone: values.phone,
          cuisine: values.cuisine,
          city: values.city,
          accepts_reservations: values.accepts_reservations,
          table_count: Number(values.table_count),
          tags: [values.type],
          settings: { hours: values.hours, onlineOrders: values.online_orders, contactEmail: values.contact_email, website: values.website, type: values.type },
        }),
      { toast },
    )
    if (restaurant) {
      // The demo store creates the tables itself; the API needs one request per table.
      const tables = API_MODE ? Array.from({ length: Number(values.table_count) }, (_, i) => ({ table_number: i + 1, capacity: 4 })) : []
      const categories = values.starter_menu ? ['Starters', 'Mains', 'Desserts', 'Drinks'] : []
      let failed = 0
      for (const table of tables) await gateway.createTable(restaurant.id, table).catch(() => failed++)
      for (const [position, name] of categories.entries()) await gateway.saveCategory(restaurant.id, { name, position }).catch(() => failed++)
      if (failed) toast.error(`${failed} starter tables or menu categories could not be created`, 'Add them from Tables and Menu.')
      try {
        localStorage.setItem('ros.workspace', JSON.stringify(restaurant.id))
      } catch {
        /* ignore */
      }
      toast.success(
        `${restaurant.name} is ready`,
        API_MODE ? 'You can start setting up straight away.' : 'Your listing is in review. You can start setting up straight away.',
      )
      setSaving(false)
      navigate('/app')
      return
    }
    setSaving(false)
  }

  const aside = joining ? (
    <div className="stack" style={{ '--gap': '20px' }}>
      <p className="eyebrow" style={{ color: 'var(--ember-200)' }}>Joining a team</p>
      <ol className="step-list">
        {['Create your account', 'Your owner adds you on the Team page', 'Sign in and start your shift'].map((t, i) => (
          <li key={t} className={cx('step-list__item', i === 0 && 'is-current')}>
            <span className="step-list__dot">{i + 1}</span>
            {t}
          </li>
        ))}
      </ol>
      <p style={{ opacity: 0.8 }}>Your role (manager or staff) is set by the restaurant owner and decides what you can see and do.</p>
    </div>
  ) : (
    <div className="stack" style={{ '--gap': '28px' }}>
      <div>
        <p className="eyebrow" style={{ color: 'var(--ember-200)' }}>Set up your restaurant</p>
        <p className="auth__quote" style={{ marginTop: 8 }}>About 5 minutes. You can change everything later.</p>
      </div>
      <ol className="step-list">
        {STEPS.map((s, i) => (
          <li key={s.key} className={cx('step-list__item', i < step && 'is-done', i === step && 'is-current')}>
            <span className="step-list__dot">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
            {s.title}
          </li>
        ))}
      </ol>
    </div>
  )

  return (
    <AuthLayout variant="business" aside={aside}>
      {!joining && (
        <>
          <div className="steps" aria-hidden="true">
            {STEPS.map((s, i) => (
              <span key={s.key} className={cx('steps__item', i < step && 'is-done', i === step && 'is-current')} />
            ))}
          </div>
          <p className="eyebrow">
            Step {step + 1} of {STEPS.length}
          </p>
        </>
      )}
      <h1 className="auth__title" style={{ marginTop: 8 }}>
        {current.title}
      </h1>
      <p className="auth__subtitle">{current.intro}</p>

      <form
        className="stack"
        style={{ '--gap': '18px', marginTop: 28 }}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          if (!saving) next()
        }}
      >
        {errors.detail && <Alert tone="danger">{errors.detail}</Alert>}
        {current.key === 'account' && (
          <>
            <div className="form-grid form-grid--2">
              <Field label="First name" required error={errors.first_name}>
                <Input autoComplete="given-name" {...bind('first_name')} />
              </Field>
              <Field label="Last name">
                <Input autoComplete="family-name" {...bind('last_name')} />
              </Field>
            </div>
            <Field label="Work email" required error={errors.email}>
              <Input type="email" autoComplete="email" {...bind('email')} />
            </Field>
            <Field label="Password" required error={errors.password} hint="At least 8 characters, with letters and numbers.">
              <PasswordInput autoComplete="new-password" {...bind('password')} />
            </Field>
            <div>
              <Checkbox label="I agree to the Terms of Service and Data Processing Agreement" checked={values.terms} onChange={(e) => set('terms', e.target.checked)} />
              {errors.terms && <p className="field__error" style={{ marginTop: 6 }}>{errors.terms}</p>}
            </div>
          </>
        )}

        {current.key === 'details' && (
          <>
            <Field label="Restaurant name" required error={errors.name}>
              <Input {...bind('name')} placeholder="e.g. Olea Kitchen & Bar" />
            </Field>
            <Field label="Cuisine" required error={errors.cuisine} hint="e.g. Mediterranean, Japanese, Steakhouse">
              <Input {...bind('cuisine')} />
            </Field>
            <Field label="Short description" hint="One or two sentences for your public listing.">
              <Textarea rows={3} {...bind('description')} />
            </Field>
          </>
        )}

        {current.key === 'type' && (
          <div>
            <div className="choice-grid" role="radiogroup" aria-label="Restaurant type">
              {TYPES.map(([label, icon, hint]) => (
                <button key={label} type="button" role="radio" aria-checked={values.type === label} className="choice" onClick={() => set('type', label)}>
                  <Icon name={icon} />
                  <span className="strong text-sm">{label}</span>
                  <span className="text-xs text-muted">{hint}</span>
                </button>
              ))}
            </div>
            {errors.type && <p className="field__error" style={{ marginTop: 8 }}>{errors.type}</p>}
          </div>
        )}

        {current.key === 'contact' && (
          <>
            <Field label="Phone" required error={errors.phone}>
              <Input type="tel" autoComplete="tel" {...bind('phone')} placeholder="+351 21 555 0100" />
            </Field>
            <Field label="Contact email" required error={errors.contact_email} hint="For booking confirmations and guest questions.">
              <Input type="email" {...bind('contact_email')} />
            </Field>
            <Field label="Website" hint="Optional.">
              <Input type="url" {...bind('website')} placeholder="https://" />
            </Field>
          </>
        )}

        {current.key === 'location' && (
          <>
            <Field label="Street address" required error={errors.address}>
              <Input autoComplete="street-address" {...bind('address')} />
            </Field>
            <div className="form-grid form-grid--2">
              <Field label="City" required error={errors.city}>
                <Input autoComplete="address-level2" {...bind('city')} />
              </Field>
              <Field label="Country" required error={errors.country}>
                <Select {...bind('country')}>
                  {['Portugal', 'Spain', 'France', 'United Kingdom', 'Germany', 'Rwanda', 'Kenya', 'Nigeria', 'United States', 'Canada'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </>
        )}

        {current.key === 'hours' && (
          <>
            <HoursEditor hours={values.hours} onChange={(h) => set('hours', h)} />
            {errors.hours && <Alert tone="danger">{errors.hours}</Alert>}
          </>
        )}

        {current.key === 'config' && (
          <>
            <Field label="Number of tables" error={errors.table_count} hint="We create numbered tables with 4 seats. Adjust them later.">
              <Input type="number" min="0" max="200" {...bind('table_count')} />
            </Field>
            {[
              ['accepts_reservations', 'Accept online reservations', 'Guests can book tables from your listing.'],
              ['online_orders', 'Accept online orders', 'Guests can order ahead for pickup.'],
              ['starter_menu', 'Create starter menu categories', 'Starters, Mains, Desserts and Drinks.'],
            ].map(([key, title, hint]) => (
              <div key={key} className="list-row">
                <div className="spacer">
                  <p className="list-row__title">{title}</p>
                  <p className="text-sm text-muted">{hint}</p>
                </div>
                <Switch checked={values[key]} onChange={(v) => set(key, v)} label={title} />
              </div>
            ))}
          </>
        )}

        {current.key === 'review' && (
          <>
            <div className="card" style={{ padding: 20 }}>
              <DetailList
                items={[
                  ['Restaurant', values.name],
                  ['Type', `${values.type} · ${values.cuisine}`],
                  ['Phone', values.phone],
                  ['Email', values.contact_email],
                  ['Address', [values.address, values.city, values.country].join(', ')],
                  ['Open', `${values.hours.filter((h) => h.open).length} days a week`],
                  ['Tables', values.table_count],
                  ['Online reservations', values.accepts_reservations ? 'On' : 'Off'],
                  ['Online orders', values.online_orders ? 'On' : 'Off'],
                ]}
              />
            </div>
            {API_MODE ? (
              <Alert tone="warning" title="Not everything is saved yet">
                The RMS API stores the restaurant name, description, phone and address. Your {NOT_STORED_BY_API} are not saved yet; you can set them once
                the platform supports them.
              </Alert>
            ) : (
              <Alert tone="info" title="What happens next">
                Your public listing goes live after a quick review by our team, usually within one business day. You can set up your menu, tables and team right away.
              </Alert>
            )}
          </>
        )}

        <div className="row" style={{ marginTop: 8 }}>
          {step > (signedIn ? 1 : 0) ? (
            <Button variant="ghost" icon="arrowLeft" onClick={() => setStep((s) => s - 1)}>
              Back
            </Button>
          ) : !signedIn ? (
            <Link to="/business/register" className="btn btn--ghost">
              <Icon name="arrowLeft" /> Change
            </Link>
          ) : (
            <span />
          )}
          <span className="spacer" />
          <Button type="submit" size="lg" loading={saving} trailingIcon={current.key === 'review' ? 'check' : 'arrowRight'}>
            {current.key === 'review' ? 'Create restaurant' : current.key === 'account' ? 'Create account' : 'Continue'}
          </Button>
        </div>
      </form>
      {!signedIn && step === 0 && (
        <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>
          Already have an account? <Link to="/business/sign-in" className="strong" style={{ color: 'var(--color-primary)' }}>Sign in</Link>
        </p>
      )}
    </AuthLayout>
  )
}
