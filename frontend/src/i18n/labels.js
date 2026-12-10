/*
 * Display names for codes the API sends (statuses, audit actions, payment methods…).
 * Codes without a translation fall back to a readable form of the code itself,
 * so a new backend value shows as "Order refunded" rather than breaking.
 */
import { humanize } from '../utils/format'
import { translate } from './runtime'

/** The translation at `key`, or `fallback` when there is none. */
export function labelFor(key, fallback) {
  const value = translate(key)
  return value === key ? fallback : value
}

/** codeLabel('audit', 'order_created') → "Order created" in the current language. */
export const codeLabel = (group, code) => (code == null || code === '' ? '' : labelFor(`labels.${group}.${code}`, humanize(code)))
