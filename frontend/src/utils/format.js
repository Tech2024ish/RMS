/* Locale-aware formatting. One place to change currency and locale. */
export const LOCALE = 'en-US'
export let CURRENCY = 'USD'

/**
 * The currency amounts are shown in: the selected restaurant's currency in the
 * business workspace, the platform default elsewhere (set from the API).
 */
let PLATFORM_CURRENCY = 'USD'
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

const formatters = new Map()
function moneyFormat(currency, compact) {
  const key = `${currency}|${compact}`
  if (!formatters.has(key)) {
    let format
    try {
      format = new Intl.NumberFormat(LOCALE, { style: 'currency', currency, ...(compact ? { notation: 'compact', maximumFractionDigits: 1 } : {}) })
    } catch {
      format = new Intl.NumberFormat(LOCALE, { style: 'currency', currency: 'USD' })
    }
    formatters.set(key, format)
  }
  return formatters.get(key)
}

export const toNumber = (v) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}

export const formatMoney = (v, { compact = false, currency = CURRENCY } = {}) => moneyFormat(currency, compact).format(toNumber(v))

export const formatNumber = (v, digits = 0) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: digits }).format(toNumber(v))

export const formatPercent = (v, digits = 0) => new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: digits }).format(v)

/** Date-only strings ("2026-12-08") are read as local dates, not UTC midnight. */
export function parseDate(value) {
  if (value instanceof Date) return value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  return new Date(value)
}

export const formatDate = (v, opts = { dateStyle: 'medium' }) => new Intl.DateTimeFormat(LOCALE, opts).format(parseDate(v))

export const formatDateTime = (v) => formatDate(v, { dateStyle: 'medium', timeStyle: 'short' })

export const formatShortDate = (v) => formatDate(v, { month: 'short', day: 'numeric' })

export const formatWeekday = (v) => formatDate(v, { weekday: 'short', month: 'short', day: 'numeric' })

/** "19:30" → "7:30 PM" */
export function formatTime(value) {
  const [h, m] = String(value).split(':').map(Number)
  const d = new Date()
  d.setHours(h || 0, m || 0, 0, 0)
  return new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit' }).format(d)
}

const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' })

export function formatRelative(value) {
  const seconds = Math.round((parseDate(value).getTime() - Date.now()) / 1000)
  const abs = Math.abs(seconds)
  if (abs < 60) return 'just now'
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour')
  if (abs < 86400 * 30) return rtf.format(Math.round(seconds / 86400), 'day')
  return formatDate(value)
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
  if (!p) return 'Unknown'
  return [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email || 'Unknown'
}

export function initials(name) {
  return String(name)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

export function humanize(value) {
  const s = String(value).replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export const pluralize = (n, word, plural = `${word}s`) => `${formatNumber(n)} ${n === 1 ? word : plural}`
