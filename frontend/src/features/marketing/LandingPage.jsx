import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, ButtonLink, Icon, SegmentedControl, StatusBadge } from '../../components/ui'
import { LogoMark } from '../../components/brand/Logo'
import { SiteFooter, SiteHeader } from '../../components/layout/SiteChrome'
import { cx } from '../../utils/cx'
import './marketing.css'

const img = (id, w = 900) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`
const section = (id) => ({ pathname: '/', hash: `#${id}` })

function usePrefersReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)'
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/** Fades sections in as they scroll into view. Content stays visible if JS or the observer is unavailable. */
function useReveal() {
  const ref = useRef(null)
  useEffect(() => {
    const root = ref.current
    if (!root) return undefined
    const els = root.querySelectorAll('[data-reveal]')
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    root.classList.add('reveal-ready')
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add('is-visible')
            io.unobserve(e.target)
          }
        }),
      { rootMargin: '0px 0px -8% 0px' },
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])
  return ref
}

/** True while the element is on screen; used to run animations only when someone can see them. */
function useInView(ref, rootMargin = '0px') {
  const [inView, setInView] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) return undefined
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { rootMargin })
    io.observe(el)
    return () => io.disconnect()
  }, [ref, rootMargin])
  return inView
}

/** An image that falls back to a branded tile when the photo cannot load. */
function Photo({ id, w, alt = '', fallbackIcon = 'utensils', className }) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <span className={cx('photo-fallback', className)} role={alt ? 'img' : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>
        <Icon name={fallbackIcon} size={36} />
      </span>
    )
  }
  return <img className={className} src={img(id, w)} alt={alt} loading="lazy" onError={() => setFailed(true)} />
}

/* ------------------------------------------------------------------ Hero */

const HERO_WORDS = ['Paperwork.', 'Spreadsheets.', 'Guesswork.']

function RotatingWord() {
  const reduced = usePrefersReducedMotion()
  const [i, setI] = useState(0)
  useEffect(() => {
    if (reduced) return undefined
    const t = setInterval(() => setI((n) => (n + 1) % HERO_WORDS.length), 2600)
    return () => clearInterval(t)
  }, [reduced])
  return (
    <span className="rotator" aria-hidden="true">
      <span key={HERO_WORDS[i]} className="rotator__word">
        {HERO_WORDS[i]}
      </span>
    </span>
  )
}

/* Illustrative numbers for the marketing preview only; the real dashboard reads every figure from the API. */
const SAMPLE = {
  today: {
    stats: [
      ['cart', '124', 'Total orders'],
      ['calendar', '68', 'Reservations'],
      ['table', '18 / 24', 'Tables occupied'],
    ],
    change: '+12%',
    bars: [['10', 22], ['11', 35], ['12', 68], ['13', 82], ['14', 54], ['15', 30], ['16', 26], ['17', 44], ['18', 70], ['19', 96], ['20', 88], ['21', 58]],
    unit: 'h',
  },
  week: {
    stats: [
      ['cart', '812', 'Total orders'],
      ['calendar', '403', 'Reservations'],
      ['table', '74%', 'Avg. occupancy'],
    ],
    change: '+8%',
    bars: [['Mon', 48], ['Tue', 52], ['Wed', 61], ['Thu', 70], ['Fri', 94], ['Sat', 100], ['Sun', 77]],
    unit: '',
  },
}

const LIVE_EVENTS = [
  ['calendar', 'info', 'New reservation', 'Party of 4 · 8:30 PM · Table 9'],
  ['receipt', 'success', 'Order #2145 ready', 'Table 6 · 2 items'],
  ['package', 'warning', 'Low stock', 'Olive oil · 2 bottles left'],
  ['card', 'success', 'Payment recorded', 'Order #2139 · paid in full'],
]

function HeroDashboard() {
  const [period, setPeriod] = useState('today')
  const [event, setEvent] = useState(0)
  const reduced = usePrefersReducedMotion()
  const data = SAMPLE[period]
  useEffect(() => {
    if (reduced) return undefined
    const t = setInterval(() => setEvent((n) => (n + 1) % LIVE_EVENTS.length), 3800)
    return () => clearInterval(t)
  }, [reduced])
  const [icon, tone, title, body] = LIVE_EVENTS[event]
  return (
    <div className="hero__media">
      <Photo id="photo-1517248135467-4c7edcad34c4" w={1200} className="hero__photo" fallbackIcon="store" />
      <div className="hero__photo-shade" aria-hidden="true" />

      <div className="live-chip" aria-hidden="true" key={event}>
        <span className="live-chip__icon" style={{ background: `var(--color-${tone}-soft)`, color: `var(--color-${tone})` }}>
          <Icon name={icon} size={16} />
        </span>
        <span>
          <strong>{title}</strong>
          <span>{body}</span>
        </span>
      </div>

      <section className="dash-card" aria-label="RMS dashboard preview with sample data">
        <header className="dash-card__head">
          <div className="row" style={{ '--gap': '8px' }}>
            <LogoMark size={22} />
            <h2>RMS Dashboard</h2>
          </div>
          <SegmentedControl
            label="Preview period"
            value={period}
            onChange={setPeriod}
            className="dash-card__period"
            options={[
              { value: 'today', label: 'Today' },
              { value: 'week', label: 'This week' },
            ]}
          />
        </header>
        <div className="dash-card__stats">
          {data.stats.map(([ic, value, label]) => (
            <div key={label} className="dash-stat">
              <span className="dash-stat__icon">
                <Icon name={ic} size={15} />
              </span>
              <strong className="tabular" key={value}>
                {value}
              </strong>
              <span>{label}</span>
            </div>
          ))}
        </div>
        <div className="dash-card__chart">
          <div className="row row--between">
            <p className="strong text-sm">Sales overview</p>
            <span className="dash-card__delta">
              <Icon name="trend" size={14} /> {data.change}
            </span>
          </div>
          <div className="bars" role="img" aria-label={`Sample sales by ${period === 'today' ? 'hour' : 'day'}`}>
            {data.bars.map(([label, v], i) => (
              <span key={`${period}-${label}`} className="bars__col" style={{ '--h': `${v}%`, '--i': i }}>
                <span className="bars__bar" data-tip={`${label}${data.unit}: ${v}%`} />
                <span className="bars__label">{label}</span>
              </span>
            ))}
          </div>
        </div>
        <p className="dash-card__note">Sample data for illustration</p>
      </section>
    </div>
  )
}

function Hero() {
  return (
    <section className="hero" id="home">
      <div className="container hero__inner">
        <div className="hero__copy">
          <p className="hero__pill" data-reveal>
            <Icon name="sparkles" size={14} /> The smarter way to manage your restaurant
          </p>
          <h1 className="hero__title" data-reveal style={{ '--i': 1 }}>
            <span className="sr-only">Run your restaurant. Not your paperwork.</span>
            <span aria-hidden="true">Run Your Restaurant.</span>
            <span aria-hidden="true" className="hero__title-line">
              Not Your <RotatingWord />
            </span>
          </h1>
          <p className="hero__lead" data-reveal style={{ '--i': 2 }}>
            One powerful platform to manage orders, reservations, tables, menus, inventory and your restaurant’s performance.
          </p>
          <div className="hero__ctas" data-reveal style={{ '--i': 3 }}>
            <ButtonLink to="/business/sign-in" size="lg" trailingIcon="arrowRight" className="btn--pill">
              Explore RMS
            </ButtonLink>
            <Link to={section('how-it-works')} className="btn btn--lg btn--secondary btn--pill play-link">
              <span className="play-link__icon">
                <Icon name="play" size={12} />
              </span>
              See how it works
            </Link>
          </div>
          <div className="hero__trust" data-reveal style={{ '--i': 4 }}>
            <span className="hero__trust-mark" aria-hidden="true" />
            <p>
              Built for
              <strong>modern restaurants</strong>
            </p>
            <div className="hero__dishes" aria-hidden="true">
              {['photo-1504674900247-0877df9cc836', 'photo-1565299624946-b28f40a0ae38', 'photo-1568901346375-23c9450c58cd', 'photo-1579584425555-c3ce17fd4351'].map((id) => (
                <Photo key={id} id={id} w={120} className="hero__dish" />
              ))}
            </div>
            <Link to="/eat" className="hero__guest">
              Hungry? Find a table <Icon name="arrowRight" size={14} />
            </Link>
          </div>
        </div>
        <HeroDashboard />
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ Features */

const FEATURES = [
  {
    id: 'orders',
    icon: 'cart',
    title: 'Order Management',
    short: 'Organize and monitor orders.',
    body: 'Build an order from the menu in a few taps, link it to a table and move it through each status your kitchen uses.',
    points: ['Menu-driven order builder with search and quantity controls', 'Prices and totals are calculated by the server, never by the browser', 'A clear status trail from new ticket to completed'],
    roles: ['owner', 'manager', 'staff'],
    to: '/app/orders',
  },
  {
    id: 'reservations',
    icon: 'calendar',
    title: 'Reservations',
    short: 'Manage bookings with ease.',
    body: 'Capture date, time, party size and guest details, then confirm, update or cancel as plans change.',
    points: ['Conflicting bookings are rejected by the system with a clear message', 'Any team member can take a booking; owners and managers confirm or cancel', 'Cancellations always ask for confirmation first'],
    roles: ['owner', 'manager'],
    to: '/app/reservations',
  },
  {
    id: 'tables',
    icon: 'table',
    title: 'Table Management',
    short: 'Track seating arrangements.',
    body: 'Keep every table, its capacity and its current status in one place, as a list or as a visual floor layout.',
    points: ['List view and visual floor layout', 'Spot available, occupied and reserved tables instantly', 'Everyone can view tables; owners and managers change them'],
    roles: ['owner', 'manager'],
    to: '/app/tables',
  },
  {
    id: 'menu',
    icon: 'book',
    title: 'Menu Management',
    short: 'Update menus and categories.',
    body: 'Organise dishes into categories with prices, descriptions and availability your team can trust.',
    points: ['Categories and items with prices and descriptions', 'Switch a dish off the moment it sells out', 'The whole team can view the menu; the owner edits it'],
    roles: ['owner'],
    to: '/app/menu',
  },
  {
    id: 'inventory',
    icon: 'package',
    title: 'Inventory',
    short: 'Track stock and movements.',
    body: 'Record stock received, used, wasted and adjusted. Every change is kept as a permanent movement record.',
    points: ['Current stock and units for every item', 'Movement history that cannot be overwritten', 'Owners and managers record usage; orders do not reduce stock automatically'],
    roles: ['owner', 'manager'],
    to: '/app/inventory',
  },
  {
    id: 'payments',
    icon: 'card',
    title: 'Payments',
    short: 'Keep accurate payment records.',
    body: 'Record cash, card-terminal, mobile money and bank transfer payments against each order and see what is still outstanding.',
    points: ['A payment can never exceed the outstanding balance', 'Payment history stays consistent and cannot be rewritten', 'RMS keeps the records; it is not a payment gateway and does not charge cards'],
    roles: ['owner', 'manager', 'staff'],
    to: '/app/payments',
  },
  {
    id: 'reports',
    icon: 'chart',
    title: 'Reports & Analytics',
    short: 'Get insights and make better decisions.',
    body: 'Sales, orders, payments, reservations and stock for any date range, with charts, tables and filters.',
    points: ['Every figure comes from your recorded data', 'Popular dishes and outstanding balances', 'Export to CSV for your accountant'],
    roles: ['owner', 'manager'],
    to: '/app/reports',
  },
  {
    id: 'team',
    icon: 'users',
    title: 'Team Management',
    short: 'Manage staff and members.',
    body: 'Invite people to your restaurant, give each one the right role and remove access when they leave.',
    points: ['Owner, manager and staff roles', 'Invite members, change roles or deactivate access', 'An audit history of who changed what, and when'],
    roles: ['owner'],
    to: '/app/team',
  },
]

const ROLE_LABEL = { owner: 'Owner', manager: 'Manager', staff: 'Staff' }

function FeatureExplorer() {
  const [activeId, setActiveId] = useState(FEATURES[0].id)
  const active = FEATURES.find((f) => f.id === activeId)
  const move = (e, index) => {
    const cols = window.innerWidth >= 1024 ? 4 : 2
    const map = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }
    if (!(e.key in map)) return
    e.preventDefault()
    const next = (index + map[e.key] + FEATURES.length) % FEATURES.length
    setActiveId(FEATURES[next].id)
    document.getElementById(`feature-${FEATURES[next].id}`)?.focus()
  }
  return (
    <section className="section" id="features">
      <div className="container">
        <div className="section__head section__head--center" data-reveal>
          <h2 className="section__title">Everything your restaurant needs. All in one place.</h2>
          <p className="section__lead">Powerful features to simplify your daily operations. Pick one to see what it does.</p>
        </div>
        <div className="feature-grid" role="tablist" aria-label="RMS features">
          {FEATURES.map((f, i) => (
            <button
              key={f.id}
              id={`feature-${f.id}`}
              type="button"
              role="tab"
              aria-selected={f.id === activeId}
              aria-controls="feature-panel"
              tabIndex={f.id === activeId ? 0 : -1}
              className={cx('feature-tile', f.id === activeId && 'is-active')}
              onClick={() => setActiveId(f.id)}
              onKeyDown={(e) => move(e, i)}
              data-reveal
              style={{ '--i': i % 4 }}
            >
              <span className="feature-tile__icon">
                <Icon name={f.icon} size={20} />
              </span>
              <span className="feature-tile__title">{f.title}</span>
              <span className="feature-tile__body">{f.short}</span>
            </button>
          ))}
        </div>
        <div id="feature-panel" role="tabpanel" aria-labelledby={`feature-${active.id}`} className="feature-panel" key={active.id}>
          <div className="feature-panel__main">
            <span className="feature-panel__icon">
              <Icon name={active.icon} size={26} />
            </span>
            <div>
              <h3>{active.title}</h3>
              <p className="text-muted">{active.body}</p>
            </div>
          </div>
          <ul className="check-list">
            {active.points.map((p) => (
              <li key={p}>
                <Icon name="checkCircle" />
                {p}
              </li>
            ))}
          </ul>
          <div className="feature-panel__side">
            <p className="text-xs text-subtle">Who can manage it</p>
            <div className="row row--wrap" style={{ '--gap': '6px' }}>
              {Object.keys(ROLE_LABEL).map((r) => (
                <span key={r} className={cx('role-chip', !active.roles.includes(r) && 'is-off')}>
                  <Icon name={active.roles.includes(r) ? 'check' : 'minus'} size={12} />
                  {ROLE_LABEL[r]}
                </span>
              ))}
            </div>
            <ButtonLink to={active.to} variant="secondary" size="sm" trailingIcon="arrowRight">
              Open {active.title.toLowerCase()}
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ How it works */

const STEPS = [
  ['store', 'Create your restaurant', 'A guided setup for your details, contact information, opening hours and tables.'],
  ['book', 'Build your menu and floor', 'Add categories, dishes and prices, then lay out your tables with their capacities.'],
  ['users', 'Invite your team', 'Add managers and staff. Each person sees only what their role allows.'],
  ['zap', 'Run service, read results', 'Take bookings and orders, record payments and stock, then review your reports.'],
]
const STEP_MS = 5200

function StepVisual({ step }) {
  if (step === 0)
    return (
      <div className="mock stack" style={{ '--gap': '10px' }}>
        {[['Restaurant details', true], ['Contact information', true], ['Opening hours', true], ['Tables', false]].map(([t, done]) => (
          <div key={t} className="mock__row">
            <span className={cx('mock__check', done && 'is-done')}>{done && <Icon name="check" size={12} />}</span>
            <span className="spacer">{t}</span>
            <span className="text-xs text-subtle">{done ? 'Done' : 'Next'}</span>
          </div>
        ))}
      </div>
    )
  if (step === 1)
    return (
      <div className="mock stack" style={{ '--gap': '14px' }}>
        <div className="row row--wrap" style={{ '--gap': '6px' }}>
          {['Starters', 'Mains', 'Desserts', 'Drinks'].map((c, i) => (
            <span key={c} className={cx('mock__chip', i === 1 && 'is-active')}>
              {c}
            </span>
          ))}
        </div>
        <div className="mock__floor">
          {[['1', 'available'], ['2', 'occupied'], ['3', 'reserved'], ['4', 'available'], ['5', 'occupied'], ['6', 'available']].map(([n, s]) => (
            <span key={n} className={`mock__table mock__table--${s}`}>
              <strong>T{n}</strong>
              <span>{s}</span>
            </span>
          ))}
        </div>
      </div>
    )
  if (step === 2)
    return (
      <div className="mock stack" style={{ '--gap': '8px' }}>
        {[['AO', 'Amara O.', 'owner'], ['DM', 'Daniel M.', 'manager'], ['PR', 'Priya R.', 'staff'], ['JK', 'Jon K.', 'staff']].map(([ini, n, role]) => (
          <div key={n} className="mock__row">
            <span className="mock__avatar">{ini}</span>
            <span className="spacer strong text-sm">{n}</span>
            <StatusBadge status={role} />
          </div>
        ))}
      </div>
    )
  return (
    <div className="mock stack" style={{ '--gap': '8px' }}>
      {[['#2143', 'Table 6', 'preparing'], ['#2144', 'Table 11', 'confirmed'], ['#2140', 'Table 3', 'ready'], ['#2139', 'Counter', 'completed']].map(([id, t, s]) => (
        <div key={id} className="mock__row">
          <strong className="text-sm">{id}</strong>
          <span className="spacer text-sm text-muted">{t}</span>
          <StatusBadge status={s} />
        </div>
      ))}
    </div>
  )
}

function HowItWorks() {
  const ref = useRef(null)
  const inView = useInView(ref, '-20% 0px')
  const reduced = usePrefersReducedMotion()
  const [step, setStep] = useState(0)
  const [paused, setPaused] = useState(false)
  const [hovering, setHovering] = useState(false)
  const playing = inView && !paused && !hovering && !reduced

  useEffect(() => {
    if (!playing) return undefined
    const t = setTimeout(() => setStep((s) => (s + 1) % STEPS.length), STEP_MS)
    return () => clearTimeout(t)
  }, [playing, step])

  return (
    <section className="section section--ink" id="how-it-works" ref={ref}>
      <div className="container">
        <div className="row row--between row--wrap" style={{ alignItems: 'flex-end', marginBottom: 'var(--space-10)' }} data-reveal>
          <div className="section__head" style={{ marginBottom: 0 }}>
            <p className="eyebrow" style={{ color: 'var(--ember-400)' }}>How it works</p>
            <h2 className="section__title">Up and running in an afternoon.</h2>
            <p className="section__lead">No hardware to install. Bring your team and your menu; RMS takes care of the rest.</p>
          </div>
          {!reduced && (
            <Button variant="secondary" size="sm" icon={paused ? 'play' : 'pause'} onClick={() => setPaused((p) => !p)} className="tour-toggle">
              {paused ? 'Play tour' : 'Pause tour'}
            </Button>
          )}
        </div>
        <div className="tour" onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
          <ol className="tour__steps">
            {STEPS.map(([icon, title, body], i) => (
              <li key={title}>
                <button type="button" className={cx('tour__step', i === step && 'is-active', i < step && 'is-done')} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>
                  <span className="tour__num">{i < step ? <Icon name="check" size={14} /> : `0${i + 1}`}</span>
                  <span>
                    <span className="tour__title">
                      <Icon name={icon} size={16} /> {title}
                    </span>
                    <span className="tour__body">{body}</span>
                  </span>
                  {i === step && <span className={cx('tour__progress', playing && 'is-running')} style={{ '--ms': `${STEP_MS}ms` }} key={`${step}-${playing}`} aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ol>
          <div className="tour__stage" aria-live="polite">
            <p className="text-xs" style={{ color: 'var(--ink-200)' }}>
              Step {step + 1} of {STEPS.length}
            </p>
            <h3 className="tour__stage-title">{STEPS[step][1]}</h3>
            <div key={step} className="tour__visual">
              <StepVisual step={step} />
            </div>
            <div className="row" style={{ marginTop: 'auto', '--gap': '8px' }}>
              <Button variant="ghost" size="sm" iconOnly icon="chevronLeft" label="Previous step" onClick={() => setStep((s) => (s - 1 + STEPS.length) % STEPS.length)} />
              <Button variant="ghost" size="sm" iconOnly icon="chevronRight" label="Next step" onClick={() => setStep((s) => (s + 1) % STEPS.length)} />
              <span className="spacer" />
              <ButtonLink to="/business/register" size="sm" trailingIcon="arrowRight">
                Start setup
              </ButtonLink>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ Roles */

const ROLES = [
  {
    id: 'owner',
    icon: 'crown',
    title: 'Owners',
    short: 'Monitor performance, control your business.',
    photo: 'photo-1560250097-0b93528c311a',
    tasks: ['Monitor overall restaurant performance', 'Manage restaurant information and the menu', 'Add team members and choose their roles', 'Review payments, inventory, reports and audit history'],
    sees: ['Dashboard', 'Orders', 'Reservations', 'Tables', 'Menu', 'Inventory', 'Payments', 'Reports', 'Team', 'Audit history', 'Settings'],
  },
  {
    id: 'manager',
    icon: 'briefcase',
    title: 'Managers',
    short: 'Coordinate daily operations efficiently.',
    photo: 'photo-1573497019940-1c28c88b4f3e',
    tasks: ['Monitor daily activity in real time', 'Confirm and cancel reservations, set up tables, manage orders', 'Review payments and manage inventory', 'See the team and review reports and audit history'],
    sees: ['Dashboard', 'Orders', 'Reservations', 'Tables', 'Menu', 'Inventory', 'Payments', 'Reports', 'Analytics', 'Audit history', 'Team'],
  },
  {
    id: 'staff',
    icon: 'chef',
    title: 'Staff',
    short: 'Access what you need to get the job done.',
    photo: 'photo-1577219491135-ce391730fb2c',
    tasks: ['Create orders and move them through the kitchen', 'Take new reservations', 'Check tables, the menu and stock levels', 'Record payments against orders'],
    sees: ['Dashboard', 'Orders', 'Reservations', 'Tables', 'Menu', 'Inventory', 'Payments'],
  },
]

function RoleExplorer() {
  const [activeId, setActiveId] = useState('owner')
  const active = ROLES.find((r) => r.id === activeId)
  return (
    <section className="section section--warm" id="about">
      <div className="container">
        <div className="section__head section__head--center" data-reveal>
          <h2 className="section__title">Built for everyone behind a great restaurant.</h2>
          <p className="section__lead">Each role gets its own focused workspace. Choose one to see what it includes.</p>
        </div>
        <div className="role-grid">
          {ROLES.map((r, i) => (
            <button key={r.id} type="button" className={cx('role-card', r.id === activeId && 'is-active')} aria-pressed={r.id === activeId} onClick={() => setActiveId(r.id)} data-reveal style={{ '--i': i }}>
              <span className="role-card__copy">
                <span className="role-card__icon">
                  <Icon name={r.icon} size={20} />
                </span>
                <span className="role-card__title">{r.title}</span>
                <span className="role-card__body">{r.short}</span>
              </span>
              <Photo id={r.photo} w={360} className="role-card__photo" fallbackIcon={r.icon} />
            </button>
          ))}
        </div>
        <div className="role-panel" key={active.id} aria-live="polite">
          <div>
            <h3>What {active.title.toLowerCase()} do in RMS</h3>
            <ul className="check-list">
              {active.tasks.map((t) => (
                <li key={t}>
                  <Icon name="checkCircle" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="role-panel__nav" aria-label={`Navigation a ${active.id} sees`}>
            <p className="text-xs text-subtle" style={{ marginBottom: 10 }}>
              Their sidebar
            </p>
            <div className="mini-sidebar">
              <LogoMark size={20} inverted />
              {active.sees.map((s, i) => (
                <span key={s} className={cx('mini-sidebar__item', i === 0 && 'is-active')} style={{ '--i': i }}>
                  {s}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="principles" data-reveal>
          {[
            ['shield', 'Role-based access', 'Every action is checked by the server, not only hidden in the interface.'],
            ['lock', 'Your data stays yours', 'Each restaurant’s information is isolated from every other restaurant.'],
            ['history', 'Full accountability', 'A read-only audit trail of important changes.'],
            ['checkCircle', 'One source of truth', 'Prices, totals and balances are always calculated by the system.'],
          ].map(([icon, t, b]) => (
            <div key={t} className="principle">
              <Icon name={icon} size={20} />
              <div>
                <p className="strong text-sm">{t}</p>
                <p className="text-sm text-muted">{b}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ FAQ + CTA */

const FAQS = [
  ['Does RMS process card payments?', 'No. RMS records the payments you take through your existing terminal, cash drawer, mobile money or bank transfer. It keeps complete payment records and outstanding balances per order, but it is not a payment gateway.'],
  ['Does placing an order reduce my inventory automatically?', 'Not today. Owners and managers record stock received, used, wasted and adjusted as stock movements, so your inventory history stays accurate and traceable.'],
  ['What can staff see compared with managers?', 'Staff handle service: they create orders and move them through the kitchen, take reservations and record payments, and can view tables, the menu and stock. Managers also confirm or cancel bookings and orders, set up tables and inventory, and see reports, the team and audit history. Only the owner edits the menu, manages the team and changes restaurant settings.'],
  ['How is my data protected?', 'Every request is authenticated, permissions are enforced by the server on every action, important changes are written to an audit log, and each restaurant’s data is isolated from every other restaurant.'],
  ['Can I export my data?', 'Yes. Reports export to CSV for your accountant or your own analysis.'],
  ['Does it work on tablets and phones?', 'Yes. The desktop gives the richest view, tablets suit the restaurant floor, and on a phone you can check orders, reservations and tables on the go.'],
]

function Faq() {
  const [open, setOpen] = useState(0)
  return (
    <section className="section" id="faq">
      <div className="container faq-layout">
        <div data-reveal>
          <p className="eyebrow">FAQ</p>
          <h2 className="section__title">Questions, answered.</h2>
          <p className="section__lead">Can’t find what you need? Write to us and a person will reply.</p>
          <a className="btn btn--secondary btn--pill" href="mailto:hello@rms.example" style={{ marginTop: 'var(--space-6)' }}>
            <Icon name="mail" size={16} /> hello@rms.example
          </a>
        </div>
        <div className="faq">
          {FAQS.map(([q, a], i) => {
            const isOpen = open === i
            return (
              <div key={q} className={cx('faq__item', isOpen && 'is-open')} data-reveal style={{ '--i': i % 3 }}>
                <h3>
                  <button type="button" aria-expanded={isOpen} aria-controls={`faq-${i}`} id={`faq-q-${i}`} onClick={() => setOpen(isOpen ? -1 : i)}>
                    {q}
                    <Icon name="plus" />
                  </button>
                </h3>
                <div id={`faq-${i}`} role="region" aria-labelledby={`faq-q-${i}`} className="faq__answer" hidden={!isOpen}>
                  <p>{a}</p>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function CtaBand() {
  return (
    <section className="cta-section" id="contact">
      <div className="container">
        <div className="cta-band" data-reveal>
          <span className="cta-band__mark" aria-hidden="true">
            <LogoMark size={56} inverted />
          </span>
          <div className="cta-band__copy">
            <h2>Ready to transform the way you manage your restaurant?</h2>
            <p>Set up your restaurant, invite your team and run your first service with RMS.</p>
          </div>
          <div className="cta-band__actions">
            <ButtonLink to="/business/register" size="lg" trailingIcon="arrowRight" className="btn--pill">
              Get started today
            </ButtonLink>
            <a href="mailto:hello@rms.example" className="cta-band__link">
              or talk to us
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

function BackToTop() {
  const [show, setShow] = useState(false)
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 700)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <button type="button" className={cx('back-to-top', show && 'is-visible')} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label="Back to top" tabIndex={show ? 0 : -1}>
      <Icon name="arrowUp" size={18} />
    </button>
  )
}

export default function LandingPage() {
  const ref = useReveal()
  return (
    <div className="landing">
      <SiteHeader />
      <main id="main" ref={ref}>
        <Hero />
        <FeatureExplorer />
        <HowItWorks />
        <RoleExplorer />
        <Faq />
        <CtaBand />
      </main>
      <SiteFooter />
      <BackToTop />
    </div>
  )
}
