/*
 * The active language, shared by React (through I18nProvider) and by plain
 * modules such as formatters and form validators, which call `translate()`.
 *
 * English is bundled; other languages are separate chunks loaded on first use,
 * so people who never switch never download them.
 */
import en from './locales/en/index.js'
import { createTranslator } from './core.js'
import { DEFAULT_LANGUAGE, isLanguage, languageInfo } from './languages.js'

const LOADERS = {
  fr: () => import('./locales/fr/index.js'),
  rw: () => import('./locales/rw/index.js'),
}

const loaded = new Map([[DEFAULT_LANGUAGE, en]])
const pending = new Map()

const warned = new Set()
const onMissing = (key) => {
  if (import.meta.env?.DEV && !warned.has(key)) {
    warned.add(key)
    console.warn(`[i18n] missing key: ${key}`)
  }
}

function build(lang) {
  const { locale } = languageInfo(lang)
  return { lang, locale, t: createTranslator({ messages: loaded.get(lang), fallback: en, locale, onMissing }) }
}

let active = build(DEFAULT_LANGUAGE)
const listeners = new Set()

/** Messages for a language, loading its chunk once. Unknown codes resolve to English. */
export function loadLanguage(lang) {
  if (!isLanguage(lang)) return Promise.resolve(DEFAULT_LANGUAGE)
  if (loaded.has(lang)) return Promise.resolve(lang)
  if (!pending.has(lang)) {
    pending.set(
      lang,
      LOADERS[lang]()
        .then((module) => {
          loaded.set(lang, module.default)
          return lang
        })
        .finally(() => pending.delete(lang)),
    )
  }
  return pending.get(lang)
}

/** Switch the whole interface to an already-loaded language. */
export function activate(lang) {
  if (!loaded.has(lang) || lang === active.lang) return
  active = build(lang)
  if (typeof document !== 'undefined') document.documentElement.lang = lang
  listeners.forEach((listener) => listener())
}

export const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The active { lang, locale, t }; a new object after every switch. */
export const getActive = () => active

/** Translate outside React (formatters, validators, data mappers). */
export const translate = (key, vars) => active.t(key, vars)

/** The Intl locale for formatting dates, numbers and money ("fr-FR"). */
export const currentLocale = () => active.locale

/** The active language code ("en", "fr", "rw"). */
export const currentLanguage = () => active.lang
