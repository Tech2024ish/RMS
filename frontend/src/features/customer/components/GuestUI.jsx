/* Small building blocks shared by the guest pages: open/closed status, loading and error states, filter chips, checkout steps. */
import { useEffect, useId, useRef, useState } from 'react'
import { Button, EmptyState, Icon, Skeleton } from '../../../components/ui'
import { useI18n, useT } from '../../../i18n/I18nProvider'
import { cx } from '../../../utils/cx'
import { formatTime, weekdayName } from '../../../utils/format'
import { useNow } from '../../../utils/useNow'
import { openState } from '../lib/hours'

/** "Open · until 22:00" / "Closed · opens 11:00" from the published weekly hours; nothing when there are none. */
export function OpenStatus({ hours, className }) {
  const { k } = useT('customer.ui')
  const now = useNow(60_000)
  const state = openState(hours, new Date(now))
  if (!state.known) return null
  let detail = ''
  if (state.open) detail = k('until', { time: formatTime(state.closesAt) })
  else if (state.opensInDays === 0) detail = k('opensAt', { time: formatTime(state.opensAt) })
  else if (state.opensInDays === 1) detail = k('opensTomorrow', { time: formatTime(state.opensAt) })
  else if (state.opensAt) detail = k('opensOn', { day: weekdayName(state.opensWeekday, 'short'), time: formatTime(state.opensAt) })
  return (
    <span className={cx('open-status', state.open ? 'is-open' : 'is-closed', className)}>
      <span className="open-status__dot" aria-hidden />
      <span className="strong">{state.open ? k('open') : k('closed')}</span>
      {detail && <span className="open-status__detail">· {detail}</span>}
    </span>
  )
}

/** Weekly opening hours, today highlighted. */
export function HoursList({ hours }) {
  const { k } = useT('customer.ui')
  const now = useNow(60_000)
  const today = (new Date(now).getDay() + 6) % 7
  return (
    <dl className="hours-list">
      {hours.map((row, i) => (
        <div key={i} className={cx('hours-list__row', i === today && 'is-today')}>
          <dt>{weekdayName(i, 'long')}</dt>
          <dd>{row.open ? `${formatTime(row.from)} – ${formatTime(row.to)}` : k('closed')}</dd>
        </div>
      ))}
    </dl>
  )
}

export function RestaurantCardSkeleton() {
  return (
    <div className="r-card" aria-hidden>
      <Skeleton height={0} style={{ aspectRatio: '16 / 10', borderRadius: 0 }} />
      <div className="r-card__body">
        <Skeleton width="70%" height={18} />
        <Skeleton width="50%" height={14} style={{ marginTop: 10 }} />
        <Skeleton width="40%" height={14} style={{ marginTop: 8 }} />
      </div>
    </div>
  )
}

/** A grid (or scroller) of placeholder cards while restaurants load. */
export function RestaurantGridSkeleton({ count = 6, scroll = false }) {
  const { t } = useI18n()
  return (
    <div className={scroll ? 'r-scroll' : 'r-grid'} role="status" aria-label={t('ui.loading')}>
      {Array.from({ length: count }, (_, i) => (
        <RestaurantCardSkeleton key={i} />
      ))}
    </div>
  )
}

export function DishGridSkeleton({ count = 6 }) {
  const { t } = useI18n()
  return (
    <div className="dish-list" role="status" aria-label={t('ui.loading')}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="dish-tile" aria-hidden>
          <Skeleton height={0} style={{ aspectRatio: '4 / 3', borderRadius: 0 }} />
          <div className="dish-tile__body">
            <Skeleton width="65%" height={16} />
            <Skeleton width="90%" height={12} style={{ marginTop: 8 }} />
            <Skeleton width="30%" height={16} style={{ marginTop: 12 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Rows of placeholder list cards (orders, bookings). */
export function ListSkeleton({ rows = 3 }) {
  const { t } = useI18n()
  return (
    <div className="stack" role="status" aria-label={t('ui.loading')}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="c-list-card" aria-hidden>
          <Skeleton width={64} height={64} />
          <div className="spacer stack" style={{ '--gap': '8px' }}>
            <Skeleton width="45%" height={16} />
            <Skeleton width="75%" height={12} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Something could not be loaded: a plain message and a retry button, never the raw error. */
export function LoadFailed({ title, body, onRetry }) {
  const { k } = useT('customer.ui')
  return (
    <EmptyState
      icon="alert"
      title={title ?? k('loadFailed')}
      body={body ?? k('loadFailedBody')}
      action={
        onRetry && (
          <Button variant="secondary" icon="refresh" onClick={onRetry}>
            {k('retry')}
          </Button>
        )
      }
    />
  )
}

/** items: [{ key, label, onRemove }]. Each chip removes one filter; "Clear all" removes them all. */
export function ActiveFilters({ items, onClearAll }) {
  const { k } = useT('customer.ui')
  if (!items.length) return null
  return (
    <div className="active-filters" role="group" aria-label={k('activeFilters')}>
      {items.map((f) => (
        <button key={f.key} type="button" className="chip chip--removable" onClick={f.onRemove} aria-label={k('removeFilter', { name: f.label })}>
          {f.label}
          <Icon name="x" size={14} />
        </button>
      ))}
      {items.length > 1 && (
        <button type="button" className="active-filters__clear" onClick={onClearAll}>
          {k('clearAll')}
        </button>
      )}
    </div>
  )
}

/** steps: [label]; `current` is the 0-based active step. Completed steps can be revisited with onSelect. */
export function Stepper({ steps, current, onSelect }) {
  const { k } = useT('customer.ui')
  return (
    <ol className="stepper" aria-label={k('progress')}>
      {steps.map((label, i) => {
        const done = i < current
        const content = (
          <>
            <span className="stepper__dot" aria-hidden>
              {done ? <Icon name="check" size={14} /> : i + 1}
            </span>
            <span className="stepper__label">{label}</span>
          </>
        )
        return (
          <li key={label} className={cx('stepper__step', done && 'is-done', i === current && 'is-current')} aria-current={i === current ? 'step' : undefined}>
            {done && onSelect ? (
              <button type="button" onClick={() => onSelect(i)} aria-label={k('backToStep', { step: label })}>
                {content}
              </button>
            ) : (
              <span>{content}</span>
            )}
          </li>
        )
      })}
    </ol>
  )
}

/**
 * A compact filter button ("Price ▾", or "Price: $$ ▾" once chosen) that opens a small list of
 * choices under it (buttons, so Tab and Enter work). Picking one closes the list. Escape or a click outside closes it.
 * options: [{ value, label }], with '' for "any".
 */
export function FilterDropdown({ label, value, options, onChange }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const buttonRef = useRef(null)
  const listId = useId()
  const chosen = options.find((o) => o.value === value && o.value !== '')

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false)
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const close = () => {
    setOpen(false)
    buttonRef.current?.focus()
  }

  return (
    <div className="filter-dropdown" ref={ref} onKeyDown={(e) => e.key === 'Escape' && open && close()}>
      <button ref={buttonRef} type="button" className="chip" aria-pressed={Boolean(chosen)} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}>
        {chosen ? `${label}: ${chosen.label}` : label}
        <Icon name={open ? 'chevronUp' : 'chevronDown'} size={14} />
      </button>
      {open && (
        <div id={listId} className="filter-dropdown__panel" role="group" aria-label={label}>
          {options.map((o) => (
            <button
              key={o.value || 'any'}
              type="button"
              className="filter-option"
              aria-pressed={value === o.value}
              onClick={() => {
                onChange(o.value)
                close()
              }}
            >
              <Icon name="check" size={14} className="filter-option__check" />
              <span className="filter-option__label">{o.label}</span>
              {o.count !== undefined && <span className="filter-option__count">{o.count}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
