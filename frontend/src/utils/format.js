/*
 * Locale-aware formatting. Dates, numbers and money follow the interface language
 * (see i18n/runtime.js); the currency follows the restaurant in view.
 */
import { currentLocale, translate } from '../i18n/runtime.js'

export let CURRENCY = 'RWF'

/**
 * The currency amounts are shown in: the selected restaurant's currency in the
 * business workspace, the platform default elsewhere (set from the API).
 */
let PLATFORM_CURRENCY = 'RWF'
const isCode = (code) => typeof code === 'string' && /^[A-Z]{3}$/.test(code)
export function setCurrency(code) {
  if (isCode(code)) CURRENCY = code
}
/** The platform default (from /platform/status/), used where no restaurant is in view. */
export function setPlatformCurrency(code) {
  if (isCode(code)) PLATFORM_CURRENCY = CURRENCY = code
}
/**
 * Called while rendering a screen about one restaurant (or none): amounts below
 * it use that restaurant's currency, or the platform default.
 */
export function useCurrency(code) {
  CURRENCY = isCode(code) ? code : PLATFORM_CURRENCY
}

// Intl formatters are costly to build: one per locale and options, reused.
const formatters = new Map()
function cached(kind, options, make) {
  const key = `${currentLocale()}|${kind}|${JSON.stringify(options)}`
  if (!formatters.has(key)) formatters.set(key, make(currentLocale(), options))
  return formatters.get(key)
}

function moneyFormat(currency, compact) {
  return cached('money', { currency, compact }, (locale) => {
    // Rwandan francs read as on local menus: "4,500 Frw", without cents.
    if (currency === 'RWF') {
      const number = new Intl.NumberFormat(locale, compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 0 })
      return { format: (v) => `${number.format(v)}\u00a0Frw` }
    }
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency, ...(compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}) })
    } catch {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
    }
  })
}

const numberFormat = (options) => cached('number', options, (locale, o) => new Intl.NumberFormat(locale, o))
const dateFormat = (options) => cached('date', options, (locale, o) => new Intl.DateTimeFormat(locale, o))

export const toNumber = (v) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

export const formatMoney = (v, { compact = false, currency = CURRENCY } = {}) => moneyFormat(currency, compact).format(toNumber(v))

export const formatNumber = (v, digits = 0) => numberFormat({ maximumFractionDigits: digits }).format(toNumber(v))

export const formatPercent = (v, digits = 0) => numberFormat({ style: 'percent', maximumFractionDigits: digits }).format(v)

/** Date-only strings ("2026-12-08") are read as local dates, not UTC midnight. */
export function parseDate(value) {
  if (value instanceof Date) return value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  return new Date(value)
}

/** False for a missing (null, undefined, "") or unreadable date, which formatDate cannot show. */
export const isValidDate = (value) => value != null && value !== '' && !Number.isNaN(parseDate(value).getTime())

export const formatDate = (v, opts = { dateStyle: 'medium' }) => dateFormat(opts).format(parseDate(v))

export const formatDateTime = (v) => formatDate(v, { dateStyle: 'medium', timeStyle: 'short' })

export const formatShortDate = (v) => formatDate(v, { month: 'short', day: 'numeric' })

export const formatWeekday = (v) => formatDate(v, { weekday: 'short', month: 'short', day: 'numeric' })

/** "19:30" → "7:30 PM" */
export function formatTime(value) {
  const [h, m] = String(value).split(':').map(Number)
  const d = new Date()
  d.setHours(h || 0, m || 0, 0, 0)
  return dateFormat({ hour: 'numeric', minute: '2-digit' }).format(d)
}

/**
 * "just now", "5 min ago", "in 2 hours"… Worded by the translation files rather
 * than Intl.RelativeTimeFormat, whose Kinyarwanda output is only "-2 d".
 */
export function formatRelative(value) {
  const seconds = Math.round((parseDate(value).getTime() - Date.now()) / 1000)
  const abs = Math.abs(seconds)
  const when = seconds < 0 ? 'past' : 'future'
  if (abs < 60) return translate('ui.time.justNow')
  if (abs < 3600) return translate(`ui.time.${when}.minutes`, { count: Math.round(abs / 60) })
  if (abs < 86400) return translate(`ui.time.${when}.hours`, { count: Math.round(abs / 3600) })
  if (abs < 86400 * 30) return translate(`ui.time.${when}.days`, { count: Math.round(abs / 86400) })
  return formatDate(value)
}

/** Weekday name with Monday = 0 (the API's numbering): weekdayName(0) → "Monday" / "lundi" / "Kuwa mbere". */
export function weekdayName(index, style = 'long') {
  // 1 January 2024 was a Monday.
  return dateFormat({ weekday: style }).format(new Date(2024, 0, 1 + index))
}

export function toISODate(d) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function addDays(d, days) {
  const next = new Date(d)
  next.setDate(next.getDate() + days)
  return next
}

export const today = () => toISODate(new Date())

export function fullName(p) {
  if (!p) return translate('common.unknown')
  return [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || translate('common.unknown')
}

export function initials(name) {
  return String(name)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

/** "partially_paid" → "Partially paid": the fallback for codes with no translation. */
export function humanize(value) {
  const s = String(value).replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

