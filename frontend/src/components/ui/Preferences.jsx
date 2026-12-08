/*
 * Header controls for display preferences: a light/dark toggle with an
 * animated sun↔moon glyph, and a language switcher. Both persist per device.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { useTheme } from '../../context/AppContexts'
import { LANGUAGES, useI18n } from '../../i18n/I18nProvider'
import { cx } from '../../utils/cx'
import { Icon } from './Icon'
import { SegmentedControl } from './Form'

export function ThemeToggle({ className }) {
  const { theme, toggle } = useTheme()
  const { t } = useI18n()
  const dark = theme === 'dark'
  const label = dark ? t('prefs.toLight') : t('prefs.toDark')
  const maskId = useId()
  return (
    <button type="button" className={cx('btn btn--ghost btn--icon theme-toggle', dark && 'is-dark', className)} onClick={toggle} aria-label={label} title={label}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="theme-toggle__glyph">
        <mask id={maskId}>
          <rect width="24" height="24" fill="#fff" />
          <circle className="theme-toggle__bite" cx="24" cy="4" r="7" fill="#000" />
        </mask>
        <circle className="theme-toggle__core" cx="12" cy="12" r="5" mask={`url(#${maskId})`} fill="currentColor" />
        <g className="theme-toggle__rays" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
          <path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M4.6 19.4L6 18M18 6l1.4-1.4" />
        </g>
      </svg>
    </button>
  )
}

/** `compact` shows only the globe; otherwise the globe and the language code. */
export function LanguageSwitcher({ compact = false, align = 'right', className }) {
  const { lang, setLang, t, language } = useI18n()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => !ref.current?.contains(e.target) && setOpen(false)
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    ref.current?.querySelector('[aria-checked="true"]')?.focus()
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onMenuKey = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const items = [...ref.current.querySelectorAll('[role="menuitemradio"]')]
    const i = items.indexOf(document.activeElement)
    const next = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key]
    items[next]?.focus()
  }

  return (
    <div className={cx('menu-anchor lang-switcher', className)} ref={ref}>
      <button
        type="button"
        className={cx('btn btn--ghost lang-switcher__trigger', compact && 'btn--icon')}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`${t('prefs.language')}: ${language.label}`}
        title={t('prefs.chooseLanguage')}
      >
        <Icon name="globe" size={18} />
        {!compact && <span className="lang-switcher__code">{language.short}</span>}
      </button>
      {open && (
        <div id={menuId} className={cx('menu lang-menu', align === 'left' && 'menu--left')} role="menu" aria-label={t('prefs.chooseLanguage')} onKeyDown={onMenuKey}>
          <div className="menu__label">{t('prefs.chooseLanguage')}</div>
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              role="menuitemradio"
              aria-checked={l.code === lang}
              lang={l.code}
              className={cx('menu__item lang-menu__item', l.code === lang && 'is-active')}
              onClick={() => {
                setLang(l.code)
                setOpen(false)
              }}
            >
              <span className="lang-menu__code" aria-hidden="true">{l.short}</span>
              <span className="spacer">{l.label}</span>
              {l.code === lang && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** Both controls together, for headers. */
export function PreferenceControls({ compactLanguage = false, align, className }) {
  return (
    <div className={cx('pref-controls', className)}>
      <LanguageSwitcher compact={compactLanguage} align={align} />
      <ThemeToggle />
    </div>
  )
}

/** Light / dark / system, for settings pages. */
export function ThemePicker() {
  const { preference, setPreference } = useTheme()
  const { t } = useI18n()
  return (
    <SegmentedControl
      label={t('prefs.theme')}
      value={preference}
      onChange={setPreference}
      options={[
        { value: 'light', label: t('prefs.light') },
        { value: 'dark', label: t('prefs.dark') },
        { value: 'system', label: t('prefs.system') },
      ]}
    />
  )
}

/** Every language as a segment, for settings pages. */
export function LanguagePicker() {
  const { lang, setLang, t } = useI18n()
  return <SegmentedControl label={t('prefs.language')} value={lang} onChange={setLang} options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))} />
}
