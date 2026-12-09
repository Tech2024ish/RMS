import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, ButtonLink, Icon, SegmentedControl, StatusBadge } from '../../components/ui'
import { LogoMark } from '../../components/brand/Logo'
import { SiteFooter, SiteHeader } from '../../components/layout/SiteChrome'
import { cx } from '../../utils/cx'
import { useI18n } from '../../i18n/I18nProvider'
import ContactSection from './ContactSection'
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

function RotatingWord() {
  const reduced = usePrefersReducedMotion()
  const { t } = useI18n()
  const words = t('landing.hero.words')
  const [i, setI] = useState(0)
  useEffect(() => {
    if (reduced) return undefined
    const timer = setInterval(() => setI((n) => n + 1), 2600)
    return () => clearInterval(timer)
  }, [reduced])
  const word = words[i % words.length]
  return (
    <span className="rotator" aria-hidden="true">
      <span key={word} className="rotator__word">
        {word}
      </span>
    </span>
  )
}

/* Illustrative numbers for the marketing preview only; the real dashboard reads every figure from the API. */
const SAMPLE = {
  today: {
    stats: [
      ['cart', '124', 'totalOrders'],
      ['calendar', '68', 'reservations'],
      ['table', '18 / 24', 'tablesOccupied'],
    ],
    change: '+12%',
    bars: [['10', 22], ['11', 35], ['12', 68], ['13', 82], ['14', 54], ['15', 30], ['16', 26], ['17', 44], ['18', 70], ['19', 96], ['20', 88], ['21', 58]],
    unit: 'h',
  },
  week: {
    stats: [
      ['cart', '812', 'totalOrders'],
      ['calendar', '403', 'reservations'],
      ['table', '74%', 'avgOccupancy'],
    ],
    change: '+8%',
    bars: [[0, 48], [1, 52], [2, 61], [3, 70], [4, 94], [5, 100], [6, 77]], // day index → landing.dash.days
    unit: '',
    days: true,
  },
}

// Icon and tone per live event; the text is landing.dash.live[i].
const LIVE_EVENTS = [
  ['calendar', 'info'],
  ['receipt', 'success'],
  ['package', 'warning'],
  ['card', 'success'],
]

function HeroDashboard() {
  const [period, setPeriod] = useState('today')
  const [event, setEvent] = useState(0)
  const reduced = usePrefersReducedMotion()
  const { t } = useI18n()
  const data = SAMPLE[period]
  const days = t('landing.dash.days')
  useEffect(() => {
    if (reduced) return undefined
    const timer = setInterval(() => setEvent((n) => (n + 1) % LIVE_EVENTS.length), 3800)
    return () => clearInterval(timer)
  }, [reduced])
  const [icon, tone] = LIVE_EVENTS[event]
  const [title, body] = t('landing.dash.live')[event]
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
            <h2>{t('landing.dash.title')}</h2>
          </div>
          <SegmentedControl
            label={t('landing.dash.period')}
            value={period}
            onChange={setPeriod}
            className="dash-card__period"
            options={[
              { value: 'today', label: t('landing.dash.today') },
              { value: 'week', label: t('landing.dash.week') },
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
              <span>{t(`landing.dash.${label}`)}</span>
            </div>
          ))}
        </div>
        <div className="dash-card__chart">
          <div className="row row--between">
            <p className="strong text-sm">{t('landing.dash.sales')}</p>
            <span className="dash-card__delta">
              <Icon name="trend" size={14} /> {data.change}
            </span>
          </div>
          <div className="bars" role="img" aria-label={`Sample sales by ${period === 'today' ? 'hour' : 'day'}`}>
            {data.bars.map(([raw, v], i) => {
              const label = data.days ? days[raw] : raw
              return (
                <span key={`${period}-${label}`} className="bars__col" style={{ '--h': `${v}%`, '--i': i }}>
                  <span className="bars__bar" data-tip={`${label}${data.unit}: ${v}%`} />
                  <span className="bars__label">{label}</span>
                </span>
              )
            })}
          </div>
        </div>
        <p className="dash-card__note">{t('landing.dash.sample')}</p>
      </section>
    </div>
  )
}

function Hero() {
  const { t } = useI18n()
  return (
    <section className="hero" id="home">
      <div className="container hero__inner">
        <div className="hero__copy">
          <p className="hero__pill" data-reveal>
            <Icon name="sparkles" size={14} /> {t('landing.hero.pill')}
          </p>
          <h1 className="hero__title" data-reveal style={{ '--i': 1 }}>
            <span className="sr-only">{t('landing.hero.srTitle')}</span>
            <span aria-hidden="true">{t('landing.hero.line1')}</span>
            <span aria-hidden="true" className="hero__title-line">
              {t('landing.hero.line2')} <RotatingWord />
            </span>
          </h1>
          <p className="hero__lead" data-reveal style={{ '--i': 2 }}>
            {t('landing.hero.lead')}
          </p>
          <div className="hero__ctas" data-reveal style={{ '--i': 3 }}>
            <ButtonLink to="/business/sign-in" size="lg" trailingIcon="arrowRight" className="btn--pill">
              {t('landing.hero.explore')}
            </ButtonLink>
            <Link to={section('how-it-works')} className="btn btn--lg btn--secondary btn--pill play-link">
              <span className="play-link__icon">
                <Icon name="play" size={12} />
              </span>
              {t('landing.hero.seeHow')}
            </Link>
          </div>
          <div className="hero__trust" data-reveal style={{ '--i': 4 }}>
            <span className="hero__trust-mark" aria-hidden="true" />
            <p>
              {t('landing.hero.builtFor')}
              <strong>{t('landing.hero.modern')}</strong>
            </p>
            <div className="hero__dishes" aria-hidden="true">
              {['photo-1504674900247-0877df9cc836', 'photo-1565299624946-b28f40a0ae38', 'photo-1568901346375-23c9450c58cd', 'photo-1579584425555-c3ce17fd4351'].map((id) => (
                <Photo key={id} id={id} w={120} className="hero__dish" />
              ))}
            </div>
            <Link to="/eat" className="hero__guest">
              {t('landing.hero.hungry')} <Icon name="arrowRight" size={14} />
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
    roles: ['owner', 'manager', 'staff'],
    to: '/app/orders',
  },
  {
    id: 'reservations',
    icon: 'calendar',
    roles: ['owner', 'manager'],
    to: '/app/reservations',
  },
  {
    id: 'tables',
    icon: 'table',
    roles: ['owner', 'manager'],
    to: '/app/tables',
  },
  {
    id: 'menu',
    icon: 'book',
    roles: ['owner'],
    to: '/app/menu',
  },
  {
    id: 'inventory',
    icon: 'package',
    roles: ['owner', 'manager'],
    to: '/app/inventory',
  },
  {
    id: 'payments',
    icon: 'card',
    roles: ['owner', 'manager', 'staff'],
    to: '/app/payments',
  },
  {
    id: 'reports',
    icon: 'chart',
    roles: ['owner', 'manager'],
    to: '/app/reports',
  },
  {
    id: 'team',
    icon: 'users',
    roles: ['owner'],
    to: '/app/team',
  },
]

const ROLE_IDS = ['owner', 'manager', 'staff']

/** Feature config with its translated copy (landing.features.items.<id>). */
function useFeatures() {
  const { t } = useI18n()
  return FEATURES.map((f) => ({ ...f, ...t(`landing.features.items.${f.id}`) }))
}

function FeatureExplorer() {
  const { t } = useI18n()
  const features = useFeatures()
  const [activeId, setActiveId] = useState(FEATURES[0].id)
  const active = features.find((f) => f.id === activeId)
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
          <h2 className="section__title">{t('landing.features.title')}</h2>
          <p className="section__lead">{t('landing.features.lead')}</p>
        </div>
        <div className="feature-grid" role="tablist" aria-label="RMS features">
          {features.map((f, i) => (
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
            <p className="text-xs text-subtle">{t('landing.features.who')}</p>
            <div className="row row--wrap" style={{ '--gap': '6px' }}>
              {ROLE_IDS.map((r) => (
                <span key={r} className={cx('role-chip', !active.roles.includes(r) && 'is-off')}>
                  <Icon name={active.roles.includes(r) ? 'check' : 'minus'} size={12} />
                  {t(`landing.features.roles.${r}`)}
                </span>
              ))}
            </div>
            <ButtonLink to={active.to} variant="secondary" size="sm" trailingIcon="arrowRight">
              {t('landing.features.open', { name: active.title.toLowerCase() })}
            </ButtonLink>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ How it works */

// Icon per step; title and body are landing.how.steps[i].
const STEPS = ['store', 'book', 'users', 'zap']
const STEP_MS = 5200

function StepVisual({ step }) {
  const { t } = useI18n()
  if (step === 0)
    return (
      <div className="mock stack" style={{ '--gap': '10px' }}>
        {t('landing.how.setup').map((label, i) => {
          const done = i < 3
          return (
            <div key={label} className="mock__row">
              <span className={cx('mock__check', done && 'is-done')}>{done && <Icon name="check" size={12} />}</span>
              <span className="spacer">{label}</span>
              <span className="text-xs text-subtle">{done ? t('landing.how.done') : t('landing.how.nextLabel')}</span>
            </div>
          )
        })}
      </div>
    )
  if (step === 1)
    return (
      <div className="mock stack" style={{ '--gap': '14px' }}>
        <div className="row row--wrap" style={{ '--gap': '6px' }}>
          {t('landing.how.categories').map((c, i) => (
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
      {[['#2143', 6, 'preparing'], ['#2144', 11, 'confirmed'], ['#2140', 3, 'ready'], ['#2139', null, 'completed']].map(([id, table, s]) => (
        <div key={id} className="mock__row">
          <strong className="text-sm">{id}</strong>
          <span className="spacer text-sm text-muted">{table ? t('landing.how.table', { n: table }) : t('landing.how.counter')}</span>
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
  const { t } = useI18n()
  const steps = t('landing.how.steps')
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
            <p className="eyebrow" style={{ color: 'var(--ember-400)' }}>{t('landing.how.eyebrow')}</p>
            <h2 className="section__title">{t('landing.how.title')}</h2>
            <p className="section__lead">{t('landing.how.lead')}</p>
          </div>
          {!reduced && (
            <Button variant="secondary" size="sm" icon={paused ? 'play' : 'pause'} onClick={() => setPaused((p) => !p)} className="tour-toggle">
              {paused ? t('landing.how.play') : t('landing.how.pause')}
            </Button>
          )}
        </div>
        <div className="tour" onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
          <ol className="tour__steps">
            {STEPS.map((icon, i) => {
              const [title, body] = steps[i]
              return (
                <li key={icon}>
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
              )
            })}
          </ol>
          <div className="tour__stage" aria-live="polite">
            <p className="text-xs" style={{ color: 'var(--ink-200)' }}>
              {t('landing.how.stepOf', { n: step + 1, total: STEPS.length })}
            </p>
            <h3 className="tour__stage-title">{steps[step][0]}</h3>
            <div key={step} className="tour__visual">
              <StepVisual step={step} />
            </div>
            <div className="row" style={{ marginTop: 'auto', '--gap': '8px' }}>
              <Button variant="ghost" size="sm" iconOnly icon="chevronLeft" label={t('landing.how.prev')} onClick={() => setStep((s) => (s - 1 + STEPS.length) % STEPS.length)} />
              <Button variant="ghost" size="sm" iconOnly icon="chevronRight" label={t('landing.how.next')} onClick={() => setStep((s) => (s + 1) % STEPS.length)} />
              <span className="spacer" />
              <ButtonLink to="/business/register" size="sm" trailingIcon="arrowRight">
                {t('landing.how.start')}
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
    photo: 'photo-1560250097-0b93528c311a',
    sees: ['dashboard', 'orders', 'reservations', 'tables', 'menu', 'inventory', 'payments', 'reports', 'team', 'audit', 'settings'],
  },
  {
    id: 'manager',
    icon: 'briefcase',
    photo: 'photo-1573497019940-1c28c88b4f3e',
    sees: ['dashboard', 'orders', 'reservations', 'tables', 'menu', 'inventory', 'payments', 'reports', 'analytics', 'audit', 'team'],
  },
  {
    id: 'staff',
    icon: 'chef',
    photo: 'photo-1577219491135-ce391730fb2c',
    sees: ['dashboard', 'orders', 'reservations', 'tables', 'menu', 'inventory', 'payments'],
  },
]

function RoleExplorer() {
  const { t } = useI18n()
  const roles = ROLES.map((r) => ({ ...r, ...t(`landing.roles.items.${r.id}`) }))
  const [activeId, setActiveId] = useState('owner')
  const active = roles.find((r) => r.id === activeId)
  return (
    <section className="section section--warm" id="about">
      <div className="container">
        <div className="section__head section__head--center" data-reveal>
          <h2 className="section__title">{t('landing.roles.title')}</h2>
          <p className="section__lead">{t('landing.roles.lead')}</p>
        </div>
        <div className="role-grid">
          {roles.map((r, i) => (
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
            <h3>{t('landing.roles.whatDo', { role: active.title.toLowerCase() })}</h3>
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
              {t('landing.roles.sidebar')}
            </p>
            <div className="mini-sidebar">
              <LogoMark size={20} inverted />
              {active.sees.map((s, i) => (
                <span key={s} className={cx('mini-sidebar__item', i === 0 && 'is-active')} style={{ '--i': i }}>
                  {s === 'settings' ? t('business.groups.settings') : t(`business.nav.${s}`)}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="principles" data-reveal>
          {['shield', 'lock', 'history', 'checkCircle'].map((icon, i) => {
            const [title, b] = t('landing.roles.principles')[i]
            return (
              <div key={icon} className="principle">
                <Icon name={icon} size={20} />
                <div>
                  <p className="strong text-sm">{title}</p>
                  <p className="text-sm text-muted">{b}</p>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

/* ------------------------------------------------------------------ FAQ + CTA */

/** Wraps each case-insensitive match of `query` in <mark>, for the FAQ search. */
function Highlight({ text, query }) {
  const q = query.trim()
  if (!q) return text
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'))
  return parts.map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}

/*
 * FAQ in the style of a search engine's "People also ask": each question is a
 * card; its answer slides open in a tinted panel right under it. Several can be
 * open at once, so opening one never collapses another and shifts the page.
 * A search box filters questions and answers and highlights the matches.
 */
function Faq() {
  const { t } = useI18n()
  const faqs = t('landing.faq.items')
  const [open, setOpen] = useState(() => new Set([0]))
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = faqs.map((item, i) => ({ q: item[0], a: item[1], i })).filter((f) => !q || `${f.q} ${f.a}`.toLowerCase().includes(q))
  const allOpen = shown.length > 0 && shown.every((f) => open.has(f.i))

  const toggle = (i) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  const toggleAll = () => setOpen(allOpen ? new Set() : new Set(shown.map((f) => f.i)))

  return (
    <section className="section" id="faq">
      <div className="container faq-layout">
        <div data-reveal>
          <p className="eyebrow">{t('site.nav.faq')}</p>
          <h2 className="section__title">{t('landing.faq.title')}</h2>
          <p className="section__lead">{t('landing.faq.lead')}</p>
          <a className="btn btn--secondary btn--pill" href="#contact" style={{ marginTop: 'var(--space-6)' }}>
            <Icon name="mail" size={16} /> {t('landing.faq.contact')}
          </a>
        </div>
        <div className="faq" data-reveal>
          <div className="faq__tools">
            <label className="faq__search">
              <Icon name="search" size={18} />
              <span className="sr-only">{t('landing.faq.searchLabel')}</span>
              <input
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  const term = e.target.value.trim().toLowerCase()
                  // Open every match so the answer is visible while searching.
                  if (term) setOpen(new Set(faqs.map((f, i) => (`${f[0]} ${f[1]}`.toLowerCase().includes(term) ? i : -1)).filter((i) => i >= 0)))
                }}
                placeholder={t('landing.faq.searchPlaceholder')}
              />
            </label>
            {shown.length > 1 && (
              <button type="button" className="faq__toggle-all" onClick={toggleAll}>
                {allOpen ? t('landing.faq.collapseAll') : t('landing.faq.expandAll')}
              </button>
            )}
          </div>
          <p className="sr-only" aria-live="polite">
            {q ? t('landing.faq.results', { count: shown.length }) : ''}
          </p>

          {shown.length ? (
            <ul className="faq__list">
              {shown.map(({ q: question, a: answer, i }) => {
                const isOpen = open.has(i)
                return (
                  <li key={i} className={cx('faq__item', isOpen && 'is-open')}>
                    <h3>
                      <button type="button" aria-expanded={isOpen} aria-controls={`faq-${i}`} id={`faq-q-${i}`} onClick={() => toggle(i)}>
                        <span>
                          <Highlight text={question} query={query} />
                        </span>
                        <Icon name="chevronDown" />
                      </button>
                    </h3>
                    <div id={`faq-${i}`} role="region" aria-labelledby={`faq-q-${i}`} className="faq__answer" inert={!isOpen}>
                      <div className="faq__answer-inner">
                        <p>
                          <Highlight text={answer} query={query} />
                        </p>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="faq__empty">
              <p className="strong">{t('landing.faq.noResults', { query: query.trim() })}</p>
              <p className="text-muted">{t('landing.faq.noResultsBody')}</p>
              <a className="faq__empty-link" href="#contact">
                {t('landing.faq.ask')} <Icon name="arrowRight" size={14} />
              </a>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

function CtaBand() {
  const { t } = useI18n()
  return (
    <section className="cta-section">
      <div className="container">
        <div className="cta-band" data-reveal>
          <span className="cta-band__mark" aria-hidden="true">
            <LogoMark size={56} inverted />
          </span>
          <div className="cta-band__copy">
            <h2>{t('landing.cta.title')}</h2>
            <p>{t('landing.cta.body')}</p>
          </div>
          <div className="cta-band__actions">
            <ButtonLink to="/business/register" size="lg" trailingIcon="arrowRight" className="btn--pill">
              {t('landing.cta.button')}
            </ButtonLink>
            <a href="#contact" className="cta-band__link">
              {t('landing.cta.talk')}
            </a>
          </div>
        </div>
      </div>
    </section>
  )
}

function BackToTop() {
  const [show, setShow] = useState(false)
  const { t } = useI18n()
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 700)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])
  return (
    <button type="button" className={cx('back-to-top', show && 'is-visible')} onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} aria-label={t('common.backToTop')} tabIndex={show ? 0 : -1}>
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
        <ContactSection />
      </main>
      <SiteFooter />
      <BackToTop />
    </div>
  )
}
