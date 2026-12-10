/*
 * The interface languages RMS ships. English is the source and default: every key
 * exists there first, and the other languages follow it (see tests/unit/i18n.test.mjs).
 *
 * To add a language: create locales/<code>/ with the same files as locales/en/,
 * add a loader in runtime.js, add it here, and allow the code in the backend
 * (backend/domain/identity/constants.py LANGUAGES).
 */
export const DEFAULT_LANGUAGE = 'en'

export const LANGUAGES = [
  { code: 'en', label: 'English', short: 'EN', locale: 'en-US' },
  { code: 'fr', label: 'Français', short: 'FR', locale: 'fr-FR' },
  { code: 'rw', label: 'Ikinyarwanda', short: 'RW', locale: 'rw-RW' },
]

export const isLanguage = (code) => LANGUAGES.some((l) => l.code === code)

export const languageInfo = (code) => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0]
