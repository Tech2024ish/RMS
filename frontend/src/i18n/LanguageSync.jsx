/*
 * Keeps the interface language and the signed-in account in step:
 *   - on sign-in, a language saved on the account wins over this device's;
 *   - with none saved yet, a language chosen on this device is saved to the account;
 *   - switching language while signed in saves the new choice.
 * Saving is best-effort: a failed request never blocks or reverts the switch.
 */
import { useEffect, useRef } from 'react'
import { useData } from '../data/store'
import { storedLanguage, useI18n } from './I18nProvider'

export function LanguageSync() {
  const { user, actions } = useData()
  const { lang, setLang } = useI18n()
  const account = useRef(null) // { userId, lang } as last known on the server
  const previous = useRef(lang)

  const save = (code) => {
    if (account.current) account.current.lang = code
    Promise.resolve(actions.savePreferences?.({ language: code })).catch(() => {})
  }

  const userId = user?.id ?? null
  const saved = user?.language ?? null
  useEffect(() => {
    if (!userId) {
      account.current = null
      return
    }
    if (account.current?.userId === userId) return
    account.current = { userId, lang: saved }
    if (saved && saved !== lang) setLang(saved)
    else if (!saved && storedLanguage()) save(lang)
  }, [userId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (previous.current === lang) return
    previous.current = lang
    if (account.current && account.current.lang !== lang) save(lang)
  }, [lang]) // eslint-disable-line react-hooks/exhaustive-deps

  return null
}
