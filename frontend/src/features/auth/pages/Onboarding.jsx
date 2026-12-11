import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Button, Checkbox, DetailList, Field, Icon, Input, PasswordInput, Select, Switch, Textarea, rules, schema, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { cx } from '../../../utils/cx'
import { DEFAULT_HOURS, HoursEditor } from '../../business/pages/OperatingHours'
import { useI18n } from '../../../i18n/I18nProvider'
import { rich } from '../../../i18n/rich'
import { translate } from '../../../i18n/runtime'
import { AuthLayout } from '../AuthLayout'
import { GoogleSignIn } from '../components/GoogleSignIn'
import { VerifyEmailStep } from '../components/EmailCode'

// The type is saved as a restaurant tag, so its value stays English; labels are translated.
const TYPES = [
  ['Fine dining', 'wine', 'fine'],
  ['Casual dining', 'utensils', 'casual'],
  ['Café & bakery', 'coffee', 'cafe'],
  ['Quick service', 'zap', 'quick'],
  ['Bar & lounge', 'wine', 'bar'],
  ['Cloud kitchen', 'bag', 'cloud'],
]
const typeKey = (value) => TYPES.find(([v]) => v === value)?.[2]

// Titles and intros live in locales/<lang>/auth.js under auth.onboarding.steps.<key>.
const STEPS = ['account', 'details', 'type', 'contact', 'location', 'hours', 'config', 'review'].map((key) => ({ key }))

// ISO codes; names are shown (and saved in the address) in the interface language.
const COUNTRIES = ['RW', 'KE', 'UG', 'TZ', 'BI', 'CD', 'NG', 'PT', 'ES', 'FR', 'BE', 'GB', 'DE', 'US', 'CA']
function countryName(code, locale) {
  try {
    return new Intl.DisplayNames([locale, 'en'], { type: 'region' }).of(code)
  } catch {
    return code
  }
}

// Limits of the restaurant record in the API (backend/domain/restaurants/models.py).
const maxLength = (n) => (v) => (String(v ?? '').length > n ? translate('validation.maxLength', { count: n }) : '')
const fullAddress = (v) => [v.address, v.city, v.country].filter(Boolean).join(', ')
const f = (name) => translate(`auth.fields.${name}`)

// Built when validating, so labels and messages follow the current language.
const VALIDATORS = {
  account: (v) => schema({ first_name: rules.required(f('firstName')), email: rules.email, password: rules.password, password_confirm: rules.matches('password'), terms: (x) => (!x ? translate('auth.register.termsRequired') : '') })(v),
  details: (v) => schema({ name: [rules.required(f('restaurantName')), maxLength(150)], cuisine: rules.required(f('cuisine')) })(v),
  type: (v) => schema({ type: rules.required(f('restaurantType')) })(v),
  contact: (v) =>
    schema({ phone: [rules.required(f('phone')), (x) => (!/^[+\d][\d\s()-]{6,}$/.test(x) ? translate('validation.phoneInvalid') : ''), maxLength(32)], contact_email: rules.email })(v),
  location: (v) =>
    schema({
      address: [rules.required(f('street')), (x, all) => (fullAddress(all).length > 255 ? translate('auth.onboarding.addressTooLong') : '')],
      city: rules.required(f('city')),
      country: rules.required(f('country')),
    })(v),
  hours: (v) => (v.hours.some((h) => h.open) ? {} : { hours: translate('auth.onboarding.hoursRequired') }),
  config: schema({ table_count: (v) => (Number(v) < 0 || Number(v) > 200 ? translate('auth.onboarding.tablesRange') : '') }),
  review: () => ({}),
}

/**
 * Restaurant accounts serve three roles. Only an owner creates a restaurant;
 * managers and staff create a personal account and are then added to the
 * restaurant by its owner, who assigns their role (see the Team page).
 */
// Text lives under auth.onboarding.paths.<key> (title, who, body).
const PATHS = [
  { key: 'owner', icon: 'crown' },
  { key: 'team', icon: 'users' },
  { key: 'guest', to: '/register', icon: 'utensils' },
]

const inlineLink = (to) => (text) => (
  <Link to={to} className="strong" style={{ color: 'var(--color-primary)' }}>
    {text}
  </Link>
)

function PathChooser() {
  const { t } = useI18n()
  return (
    <AuthLayout variant="business">
      <h1 className="auth__title">{t('auth.onboarding.chooseTitle')}</h1>
      <p className="auth__subtitle">{t('auth.onboarding.chooseSubtitle')}</p>
      <div className="stack" style={{ '--gap': '12px', marginTop: 28 }}>
        {PATHS.map((p) => (
          <Link key={p.key} to={p.to ?? `/business/register?as=${p.key}`} className="choice choice--path">
            <span className="choice--path__icon">
              <Icon name={p.icon} size={22} />
            </span>
            <span className="spacer">
              <span className="text-xs text-subtle" style={{ display: 'block', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                {t(`auth.onboarding.paths.${p.key}.who`)}
              </span>
              <span className="strong" style={{ display: 'block' }}>{t(`auth.onboarding.paths.${p.key}.title`)}</span>
              <span className="text-sm text-muted" style={{ display: 'block', marginTop: 2 }}>{t(`auth.onboarding.paths.${p.key}.body`)}</span>
            </span>
            <Icon name="chevronRight" />
          </Link>
        ))}
      </div>
      <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>
        {rich(t('auth.onboarding.haveAccount'), { team: inlineLink('/business/sign-in'), guest: inlineLink('/sign-in') })}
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
  const { user, actions } = useData()
  const { t, locale } = useI18n()
  const navigate = useNavigate()
  const toast = useToast()
  const joining = path === 'team'
  const steps = joining ? [{ key: 'account', join: true }] : STEPS
  const stepText = (s, part) => t(s.join ? `auth.onboarding.join.${part}` : `auth.onboarding.steps.${s.key}.${part}`)
  const [step, setStep] = useState(signedIn ? 1 : 0)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  // Set after the account is created, while the owner enters the code we emailed them.
  const [verifying, setVerifying] = useState(null)
  const [values, setValues] = useState({
    first_name: '',
    last_name: '',
    email: '',
    password: '',
    password_confirm: '',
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
    country: countryName('RW', locale),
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
      const result = await attempt(() => actions.register({ email: values.email, password: values.password, password_confirm: values.password_confirm, first_name: values.first_name, last_name: values.last_name, kind: 'business' }), { setErrors })
      if (!result) return
      if (result.verificationRequired) return setVerifying(result.email)
      if (accountReady(values.email)) return
    }
    if (current.key === 'review') return finish()
    setStep((s) => s + 1)
  }

  /** After the account exists (by email or Google): team members are done; owners go on to the restaurant. */
  function accountReady(email) {
    if (joining) {
      toast.success(t('auth.onboarding.joinedTitle'), t('auth.onboarding.joinedBody'))
      navigate('/app', { replace: true })
      return true
    }
    setValues((v) => ({ ...v, contact_email: v.contact_email || email }))
    return false
  }

  const finish = async () => {
    setSaving(true)
    {
      const restaurant = await attempt(
        () =>
          actions.createRestaurant({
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
      if (restaurant && values.starter_menu) {
        // Created in the owner's language; they are ordinary categories the owner can rename.
        for (const [position, name] of ['starters', 'mains', 'desserts', 'drinks'].map((c) => t(`auth.onboarding.starterCategories.${c}`)).entries()) {
          await attempt(() => actions.saveCategory(restaurant.id, { name, position }), { toast })
        }
      }
      setSaving(false)
      if (restaurant) {
        try {
          localStorage.setItem('ros.workspace', JSON.stringify(restaurant.id))
        } catch {
          /* ignore */
        }
        toast.success(
          t('auth.onboarding.readyTitle', { name: restaurant.name }),
          restaurant.review_state === 'pending_review' ? t('auth.onboarding.readyInReview') : t('auth.onboarding.readyLive'),
        )
        navigate('/app')
      }
    }
  }

  const aside = joining ? (
    <div className="stack" style={{ '--gap': '20px' }}>
      <p className="eyebrow" style={{ color: 'var(--ember-200)' }}>{t('auth.onboarding.join.eyebrow')}</p>
      <ol className="step-list">
        {['create', 'added', 'start'].map((key, i) => (
          <li key={key} className={cx('step-list__item', i === 0 && 'is-current')}>
            <span className="step-list__dot">{i + 1}</span>
            {t(`auth.onboarding.join.steps.${key}`)}
          </li>
        ))}
      </ol>
      <p style={{ opacity: 0.8 }}>{t('auth.onboarding.join.roleNote')}</p>
    </div>
  ) : (
    <div className="stack" style={{ '--gap': '28px' }}>
      <div>
        <p className="eyebrow" style={{ color: 'var(--ember-200)' }}>{t('auth.onboarding.asideTitle')}</p>
        <p className="auth__quote" style={{ marginTop: 8 }}>{t('auth.onboarding.asideBody')}</p>
      </div>
      <ol className="step-list">
        {STEPS.map((s, i) => (
          <li key={s.key} className={cx('step-list__item', i < step && 'is-done', i === step && 'is-current')}>
            <span className="step-list__dot">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
            {stepText(s, 'title')}
          </li>
        ))}
      </ol>
    </div>
  )

  if (verifying) {
    return (
      <AuthLayout variant="business" aside={aside}>
        <VerifyEmailStep
          email={verifying}
          experience="business"
          onVerified={({ signedIn }) => {
            if (!signedIn) return navigate('/business/sign-in', { replace: true })
            setVerifying(null)
            if (!accountReady(verifying)) setStep((s) => s + 1)
          }}
        />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout variant="business" aside={aside}>
      {!joining && (
        <>
          <div className="steps" aria-hidden="true">
            {STEPS.map((s, i) => (
              <span key={s.key} className={cx('steps__item', i < step && 'is-done', i === step && 'is-current')} />
            ))}
          </div>
          <p className="eyebrow">{t('auth.onboarding.stepOf', { step: step + 1, total: STEPS.length })}</p>
        </>
      )}
      <h1 className="auth__title" style={{ marginTop: 8 }}>
        {stepText(current, 'title')}
      </h1>
      <p className="auth__subtitle">{stepText(current, 'intro')}</p>

      <form
        className="stack"
        style={{ '--gap': '18px', marginTop: 28 }}
        noValidate
        onSubmit={(e) => {
          e.preventDefault()
          next()
        }}
      >
        {errors.detail && (
          <div style={{ marginBottom: 16 }}>
            <Alert tone="danger" title={t('auth.somethingWrong')}>{errors.detail}</Alert>
          </div>
        )}
        {current.key === 'account' && (
          <>
            <GoogleSignIn
              experience="business"
              mode="signup"
              onSignedIn={({ user: account }) => {
                setErrors({})
                setValues((v) => ({ ...v, email: account.email, first_name: account.first_name, last_name: account.last_name }))
                if (!accountReady(account.email)) setStep((s) => s + 1)
              }}
            />
            <div className="form-grid form-grid--2">
              <Field label={t('auth.fields.firstName')} required error={errors.first_name}>
                <Input autoComplete="given-name" {...bind('first_name')} />
              </Field>
              <Field label={t('auth.fields.lastName')}>
                <Input autoComplete="family-name" {...bind('last_name')} />
              </Field>
            </div>
            <Field label={t('auth.fields.workEmail')} required error={errors.email}>
              <Input type="email" autoComplete="email" {...bind('email')} />
            </Field>
            <Field label={t('auth.fields.password')} required error={errors.password} hint={t('auth.fields.passwordHint')}>
              <PasswordInput autoComplete="new-password" {...bind('password')} />
            </Field>
            <Field label={t('auth.fields.confirmPassword')} required error={errors.password_confirm}>
              <PasswordInput autoComplete="new-password" {...bind('password_confirm')} />
            </Field>
            <div>
              <Checkbox label={t('auth.onboarding.terms')} checked={values.terms} onChange={(e) => set('terms', e.target.checked)} />
              {errors.terms && <p className="field__error" style={{ marginTop: 6 }}>{errors.terms}</p>}
            </div>
          </>
        )}

        {current.key === 'details' && (
          <>
            <Field label={t('auth.fields.restaurantName')} required error={errors.name}>
              <Input {...bind('name')} placeholder={t('auth.onboarding.namePlaceholder')} />
            </Field>
            <Field label={t('auth.fields.cuisine')} required error={errors.cuisine} hint={t('auth.onboarding.cuisineHint')}>
              <Input {...bind('cuisine')} />
            </Field>
            <Field label={t('auth.fields.description')} hint={t('auth.onboarding.descriptionHint')}>
              <Textarea rows={3} {...bind('description')} />
            </Field>
          </>
        )}

        {current.key === 'type' && (
          <div>
            <div className="choice-grid" role="radiogroup" aria-label={t('auth.fields.restaurantType')}>
              {TYPES.map(([value, icon, key]) => (
                <button key={value} type="button" role="radio" aria-checked={values.type === value} className="choice" onClick={() => set('type', value)}>
                  <Icon name={icon} />
                  <span className="strong text-sm">{t(`auth.onboarding.types.${key}.label`)}</span>
                  <span className="text-xs text-muted">{t(`auth.onboarding.types.${key}.hint`)}</span>
                </button>
              ))}
            </div>
            {errors.type && <p className="field__error" style={{ marginTop: 8 }}>{errors.type}</p>}
          </div>
        )}

        {current.key === 'contact' && (
          <>
            <Field label={t('auth.fields.phone')} required error={errors.phone}>
              <Input type="tel" autoComplete="tel" {...bind('phone')} placeholder="+250 788 000 000" />
            </Field>
            <Field label={t('auth.fields.contactEmail')} required error={errors.contact_email} hint={t('auth.onboarding.contactEmailHint')}>
              <Input type="email" {...bind('contact_email')} />
            </Field>
            <Field label={t('auth.fields.website')} hint={t('ui.optional')}>
              <Input type="url" {...bind('website')} placeholder="https://" />
            </Field>
          </>
        )}

        {current.key === 'location' && (
          <>
            <Field label={t('auth.fields.street')} required error={errors.address}>
              <Input autoComplete="street-address" {...bind('address')} />
            </Field>
            <div className="form-grid form-grid--2">
              <Field label={t('auth.fields.city')} required error={errors.city}>
                <Input autoComplete="address-level2" {...bind('city')} />
              </Field>
              <Field label={t('auth.fields.country')} required error={errors.country}>
                <Select {...bind('country')}>
                  {COUNTRIES.map((code) => countryName(code, locale)).map((name) => (
                    <option key={name}>{name}</option>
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
            <Field label={t('auth.onboarding.tableCount')} error={errors.table_count} hint={t('auth.onboarding.tableCountHint')}>
              <Input type="number" min="0" max="200" {...bind('table_count')} />
            </Field>
            {['accepts_reservations', 'online_orders', 'starter_menu'].map((key) => [key, t(`auth.onboarding.options.${key}.title`), t(`auth.onboarding.options.${key}.hint`)]).map(([key, title, hint]) => (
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
                  [t('auth.onboarding.review.restaurant'), values.name],
                  [t('auth.onboarding.review.type'), `${typeKey(values.type) ? t(`auth.onboarding.types.${typeKey(values.type)}.label`) : values.type} · ${values.cuisine}`],
                  [t('auth.fields.phone'), values.phone],
                  [t('auth.fields.email'), values.contact_email],
                  [t('auth.onboarding.review.address'), [values.address, values.city, values.country].join(', ')],
                  [t('auth.onboarding.review.open'), t('auth.onboarding.review.daysAWeek', { count: values.hours.filter((h) => h.open).length })],
                  [t('auth.onboarding.review.tables'), values.table_count],
                  [t('auth.onboarding.options.accepts_reservations.title'), values.accepts_reservations ? t('auth.on') : t('auth.off')],
                  [t('auth.onboarding.options.online_orders.title'), values.online_orders ? t('auth.on') : t('auth.off')],
                ]}
              />
            </div>
            <Alert tone="info" title={t('auth.onboarding.nextTitle')}>
              {t('auth.onboarding.nextBody')}
            </Alert>
          </>
        )}

        <div className="row" style={{ marginTop: 8 }}>
          {step > (signedIn ? 1 : 0) ? (
            <Button variant="ghost" icon="arrowLeft" onClick={() => setStep((s) => s - 1)}>
              {t('ui.back')}
            </Button>
          ) : !signedIn ? (
            <Link to="/business/register" className="btn btn--ghost">
              <Icon name="arrowLeft" /> {t('auth.onboarding.change')}
            </Link>
          ) : (
            <span />
          )}
          <span className="spacer" />
          <Button type="submit" size="lg" loading={saving} trailingIcon={current.key === 'review' ? 'check' : 'arrowRight'}>
            {current.key === 'review' ? t('auth.onboarding.createRestaurant') : current.key === 'account' ? t('auth.register.submit') : t('auth.continue')}
          </Button>
        </div>
      </form>
      {!signedIn && step === 0 && (
        <p className="text-sm text-muted" style={{ marginTop: 24, textAlign: 'center' }}>
          {rich(t('auth.register.haveAccount'), { link: inlineLink('/business/sign-in') })}
        </p>
      )}
    </AuthLayout>
  )
}
