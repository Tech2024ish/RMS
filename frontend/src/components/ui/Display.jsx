/* Presentational building blocks: badges, cards, stats, states, headers. */
import { Link } from 'react-router-dom'
import { cx } from '../../utils/cx'
import { humanize, initials } from '../../utils/format'
import { Icon } from './Icon'
import { translate as t } from '../../i18n/runtime'

export function Badge({ tone = 'neutral', dot, children, className }) {
  return (
    <span className={cx('badge', tone !== 'neutral' && `badge--${tone}`, className)}>
      {dot && <span className="badge__dot" aria-hidden />}
      {children}
    </span>
  )
}

/**
 * One mapping from every domain status to a tone so a status looks the same
 * on orders, reservations, payments, inventory and admin screens. Labels come
 * from the `status` translations (locales/<lang>/common.js).
 */
const STATUS = {
  pending: ['warning'],
  confirmed: ['info'],
  preparing: ['brand'],
  ready: ['success'],
  served: ['info'],
  completed: ['neutral'],
  cancelled: ['danger'],
  available: ['success'],
  occupied: ['brand'],
  reserved: ['info'],
  inactive: ['neutral'],
  paid: ['success'],
  partially_paid: ['warning'],
  unpaid: ['danger'],
  in_stock: ['success'],
  low: ['warning'],
  out: ['danger'],
  archived: ['neutral'],
  hidden: ['warning'],
  visible: ['success'],
  approved: ['success'],
  pending_review: ['warning'],
  suspended: ['danger'],
  active: ['success'],
  deactivated: ['neutral'],
  invited: ['info'],
  operational: ['success'],
  degraded: ['warning'],
  down: ['danger'],
  high: ['danger'],
  medium: ['warning'],
  minor: ['info'],
  resolved: ['neutral'],
  open: ['danger'],
  owner: ['brand'],
  manager: ['info'],
  staff: ['neutral'],
}

/** The translated name of a status code ("partially_paid" → "Partially paid"), for badges, filters and text. */
// eslint-disable-next-line react-refresh/only-export-components
export function statusLabel(status) {
  const key = `status.${status}`
  const label = t(key)
  return label === key ? humanize(status) : label
}

export function StatusBadge({ status, label, className }) {
  const [tone] = STATUS[status] ?? ['neutral']
  return (
    <Badge tone={tone} dot className={className}>
      {label ?? statusLabel(status)}
    </Badge>
  )
}

export function Card({ title, subtitle, action, footer, flush, interactive, className, children, as: As = 'section', ...props }) {
  return (
    <As className={cx('card', flush && 'card--flush', interactive && 'card--interactive', className)} {...props}>
      {(title || action) && (
        <header className="card__header">
          <div>
            {title && <h2 className="card__title">{title}</h2>}
            {subtitle && <p className="card__subtitle">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className="card__body">{children}</div>
      {footer && <footer className="card__footer">{footer}</footer>}
    </As>
  )
}

export function StatCard({ label, value, icon, delta, deltaLabel = 'vs previous period', hint }) {
  const up = delta !== undefined && delta >= 0
  return (
    <div className="card stat">
      <div className="stat__top">
        <span>{label}</span>
        {icon && (
          <span className="stat__icon">
            <Icon name={icon} />
          </span>
        )}
      </div>
      <div className="stat__value">{value}</div>
      <div className="stat__meta">
        {delta !== undefined && (
          <span className={cx('delta', up ? 'delta--up' : 'delta--down')}>
            <Icon name={up ? 'arrowUp' : 'arrowDown'} />
            {Math.abs(delta).toFixed(1)}%
          </span>
        )}
        <span>{delta !== undefined ? deltaLabel : hint}</span>
      </div>
    </div>
  )
}

export function Avatar({ name, size = 36 }) {
  return (
    <span className="avatar" style={{ '--avatar-size': `${size}px` }} aria-hidden>
      {initials(name || '?')}
    </span>
  )
}

export function PageHeader({ title, description, actions, breadcrumbs }) {
  return (
    <div className="page-header">
      <div>
        {breadcrumbs && (
          <nav className="breadcrumbs" aria-label={t('ui.breadcrumb')}>
            {breadcrumbs.map((b, i) => (
              <span key={b.label} className="row" style={{ '--gap': '4px' }}>
                {i > 0 && <Icon name="chevronRight" size={14} />}
                {b.to ? <Link to={b.to}>{b.label}</Link> : <span aria-current="page">{b.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="page-header__title">{title}</h1>
        {description && <p className="page-header__description">{description}</p>}
      </div>
      {actions && <div className="page-header__actions">{actions}</div>}
    </div>
  )
}

export function EmptyState({ icon = 'layers', title, body, action }) {
  return (
    <div className="empty">
      <span className="empty__icon">
        <Icon name={icon} size={22} />
      </span>
      <p className="empty__title">{title}</p>
      {body && <p className="empty__body">{body}</p>}
      {action}
    </div>
  )
}

export function Alert({ tone = 'info', title, children, icon }) {
  const icons = { info: 'info', warning: 'alert', danger: 'alert', success: 'checkCircle' }
  return (
    <div className={`alert alert--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <Icon name={icon ?? icons[tone]} />
      <div>
        {title && <p className="alert__title">{title}</p>}
        {children && <div>{children}</div>}
      </div>
    </div>
  )
}

export function PageLoader({ label }) {
  return (
    <div role="status" aria-label={label ?? t('ui.loading')} style={{ display: 'grid', placeItems: 'center', minHeight: '40vh', color: 'var(--color-fg-subtle)' }}>
      <span className="spinner" style={{ width: 24, height: 24 }} />
    </div>
  )
}

export function Skeleton({ width = '100%', height = 16, style }) {
  return <div className="skeleton" style={{ width, height, ...style }} aria-hidden />
}

export function ProgressBar({ value, max = 100, tone, label }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100))
  return (
    <div className="progress" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={cx('progress__bar', tone && `progress__bar--${tone}`)} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function DetailList({ items }) {
  return (
    <dl className="details">
      {items.map(([term, value]) => (
        <div key={term} className="details__row">
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
