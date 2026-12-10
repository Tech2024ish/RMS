/*
 * Interface language for React. English is the source and default; French and
 * Kinyarwanda load on demand (see runtime.js). Strings are looked up by dotted
 * key with {var} interpolation, plurals and an English fallback:
 *
 *   const { t, lang, setLang } = useI18n()
 *   t('common.signIn')                         → "Injira"
 *   t('ui.dateRange.days', { count: 7 })      → "7 jours"
 *
 * The choice is remembered on this device and, once signed in, on the account
 * (see LanguageSync.jsx), so it follows the person to other devices.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { DEFAULT_LANGUAGE, LANGUAGES, isLanguage, languageInfo } from './languages'
import { activate, getActive, loadLanguage, subscribe } from './runtime'

export { LANGUAGES }

const STORAGE_KEY = 'ros.lang'
// How long the first paint waits for a non-English language before showing English.
const FIRST_PAINT_WAIT_MS = 2500

/** The language this device chose explicitly, or null. */
// eslint-disable-next-line react-refresh/only-export-components
export function storedLanguage() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return isLanguage(stored) ? stored : null
  } catch {
    return null
  }
}

function detect() {
  const stored = storedLanguage()
  if (stored) return stored
  const preferred = (typeof navigator !== 'undefined' && (navigator.languages ?? [navigator.language])) || []
  return preferred.map((l) => String(l).slice(0, 2).toLowerCase()).find(isLanguage) ?? DEFAULT_LANGUAGE
}

const I18nContext = createContext(null)

export function I18nProvider({ children }) {
  const active = useSyncExternalStore(subscribe, getActive, getActive)
  const [initial] = useState(detect)
  const [ready, setReady] = useState(initial === DEFAULT_LANGUAGE)

  useEffect(() => {
    if (initial === DEFAULT_LANGUAGE) {
      document.documentElement.lang = DEFAULT_LANGUAGE
      return undefined
    }
    let done = false
    const show = () => {
      if (!done) setReady(true)
      done = true
    }
    const timer = setTimeout(show, FIRST_PAINT_WAIT_MS)
    loadLanguage(initial)
      .then(activate)
      .catch((error) => console.error('[i18n] could not load language', initial, error))
      .finally(() => {
        clearTimeout(timer)
        show()
      })
    return () => clearTimeout(timer)
  }, [initial])

  /** Load (if needed) and switch to a language. `remember: false` skips saving it on this device. */
  const setLang = useCallback(async (code, { remember = true } = {}) => {
    if (!isLanguage(code)) return false
    try {
      activate(await loadLanguage(code))
    } catch (error) {
      console.error('[i18n] could not load language', code, error)
      return false
    }
    if (remember) {
      try {
        localStorage.setItem(STORAGE_KEY, code)
      } catch {
        /* storage unavailable: the choice lasts until reload */
      }
    }
    return true
  }, [])

  const value = useMemo(
    () => ({ lang: active.lang, locale: active.locale, t: active.t, setLang, language: languageInfo(active.lang), languages: LANGUAGES }),
    [active, setLang],
  )

  if (!ready) return null
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useI18n = () => useContext(I18nContext)

/**
 * `t` plus `k`, a shortcut for keys under one prefix, for screens whose text lives together:
 *   const { t, k } = useT('business.menu')
 *   k('newDish') === t('business.menu.newDish')
 * tests/unit/i18n.test.mjs checks every literal k('…') against the prefix.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useT(prefix) {
  const { t, ...rest } = useI18n()
  const k = useCallback((key, vars) => t(`${prefix}.${key}`, vars), [t, prefix])
  return { ...rest, t, k }
}
