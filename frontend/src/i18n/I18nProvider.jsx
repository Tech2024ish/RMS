/*
 * Lightweight i18n: no dependency, dotted keys, {var} interpolation and
 * English fallback. Strings may also be arrays or objects (landing content).
 *
 *   const { t, lang, setLang } = useI18n()
 *   t('common.signIn')                  → "Injira"
 *   t('shell.noMatch', { query: 'x' })  → "Nta paji ihuye na “x”."
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import en from './locales/en'
import fr from './locales/fr'
import rw from './locales/rw'

// eslint-disable-next-line react-refresh/only-export-components
export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN', locale: 'en-US' },
  { code: 'fr', label: 'Français', short: 'FR', locale: 'fr-FR' },
  { code: 'rw', label: 'Ikinyarwanda', short: 'RW', locale: 'rw-RW' },
]

const MESSAGES = { en, fr, rw }
const STORAGE_KEY = 'ros.lang'

function detect() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored && MESSAGES[stored]) return stored
  } catch {
    /* storage unavailable */
  }
  const nav = (navigator.languages ?? [navigator.language]).map((l) => String(l).slice(0, 2).toLowerCase())
  return nav.find((l) => MESSAGES[l]) ?? 'en'
}

const lookup = (dict, key) => key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), dict)

const interpolate = (value, vars) =>
  typeof value === 'string' && vars ? value.replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m)) : value

const I18nContext = createContext(null)

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(detect)

  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])

  // Persist only an explicit choice, so a detected language can still follow the browser later.
  const setLang = useCallback((code) => {
    if (!MESSAGES[code]) return
    setLangState(code)
    try {
      localStorage.setItem(STORAGE_KEY, code)
    } catch {
      /* storage unavailable */
    }
  }, [])

  const t = useCallback(
    (key, vars) => {
      const value = lookup(MESSAGES[lang], key) ?? lookup(en, key)
      if (value === undefined) {
        if (import.meta.env.DEV) console.warn(`[i18n] missing key: ${key}`)
        return key
      }
      return interpolate(value, vars)
    },
    [lang],
  )

  const value = useMemo(() => ({ lang, setLang, t, language: LANGUAGES.find((l) => l.code === lang) }), [lang, setLang, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useI18n = () => useContext(I18nContext)
