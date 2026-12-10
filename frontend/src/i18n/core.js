/*
 * Translation core: plain functions with no React, so tests and non-component
 * code can use them.
 *
 * Messages are nested objects addressed by dotted keys ("business.orders.title").
 * A value may be:
 *   - a string, with {name} placeholders filled from `vars`;
 *   - a plural object { one: '…', other: '…' } (any Intl.PluralRules category:
 *     zero, one, two, few, many, other), chosen by `vars.count`;
 *   - an array or object of strings (rich landing-page content), returned as-is.
 */

export const lookup = (dict, key) => key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), dict)

export const interpolate = (value, vars) =>
  typeof value === 'string' && vars ? value.replace(/\{(\w+)\}/g, (match, name) => (name in vars && vars[name] != null ? String(vars[name]) : match)) : value

const PLURAL_CATEGORIES = ['zero', 'one', 'two', 'few', 'many', 'other']

/** True for { one, other } style values (every key a plural category, `other` present). */
export const isPlural = (value) =>
  value != null && typeof value === 'object' && !Array.isArray(value) && 'other' in value && Object.keys(value).every((k) => PLURAL_CATEGORIES.includes(k))

const pluralRules = new Map()
function pluralCategory(locale, count) {
  if (!pluralRules.has(locale)) {
    let rules
    try {
      rules = new Intl.PluralRules(locale)
    } catch {
      rules = new Intl.PluralRules('en')
    }
    pluralRules.set(locale, rules)
  }
  return pluralRules.get(locale).select(Number(count))
}

/**
 * Build a `t(key, vars)` for one language. Missing keys fall back to English, then
 * to the key itself (and `onMissing` is told, so development can warn).
 */
export function createTranslator({ messages, fallback, locale, onMissing }) {
  return function t(key, vars) {
    let value = lookup(messages, key)
    if (value === undefined && fallback && fallback !== messages) value = lookup(fallback, key)
    if (value === undefined) {
      onMissing?.(key)
      return key
    }
    if (isPlural(value)) {
      const count = vars?.count ?? 0
      value = value[pluralCategory(locale, count)] ?? value.other
    }
    return interpolate(value, vars)
  }
}

/** Every leaf key of a message tree ("a.b.c"), treating plural objects as one leaf. */
export function leafKeys(tree, prefix = '') {
  if (tree == null || typeof tree !== 'object' || Array.isArray(tree) || isPlural(tree)) return prefix ? [prefix] : []
  return Object.entries(tree).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k))
}

/** The {placeholders} a message uses, across plural forms and array items. */
export function placeholders(value) {
  const found = new Set()
  const visit = (v) => {
    if (typeof v === 'string') for (const m of v.matchAll(/\{(\w+)\}/g)) found.add(m[1])
    else if (Array.isArray(v)) v.forEach(visit)
    else if (v && typeof v === 'object') Object.values(v).forEach(visit)
  }
  visit(value)
  return [...found].sort()
}
