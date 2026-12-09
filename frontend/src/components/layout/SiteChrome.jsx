/* Header and footer for public pages. */
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../brand/Logo'
import { Button, ButtonLink, DropdownMenu, Icon, LanguageSwitcher, PreferenceControls, ThemeToggle } from '../ui'
import { LANGUAGES, useI18n } from '../../i18n/I18nProvider'
import { cx } from '../../utils/cx'

/*
 * Section links are written as "/#id" so they work from every public page:
 * on the landing page they scroll, anywhere else they return to the landing
 * page first (App.jsx scrolls to the hash once the page has rendered).
 */
export const SITE_NAV = ['home', 'features', 'how-it-works', 'about', 'faq', 'contact']

const sectionLink = (id) => ({ pathname: '/', hash: `#${id}` })

/** Tracks which landing-page section is on screen so the nav can highlight it. */
function useActiveSection(enabled) {
  const [active, setActive] = useState('home')
  useEffect(() => {
    if (!enabled) return undefined
    const sections = SITE_NAV.map((id) => document.getElementById(id)).filter(Boolean)
    if (!sections.length) return undefined
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: [0, 0.25, 0.5] },
    )
    sections.forEach((s) => observer.observe(s))
    return () => observer.disconnect()
  }, [enabled])
  return enabled ? active : null
}

export function SiteHeader() {
  const { pathname } = useLocation()
  const onLanding = pathname === '/'
  const [scrolled, setScrolled] = useState(false)
  const [progress, setProgress] = useState(0)
  const [open, setOpen] = useState(false)
  const active = useActiveSection(onLanding)
  const navigate = useNavigate()
  const { t } = useI18n()

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 8)
      const max = document.documentElement.scrollHeight - window.innerHeight
      setProgress(max > 0 ? Math.min(1, window.scrollY / max) : 0)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <header className={cx('site-header', scrolled && 'is-scrolled')}>
      <div className="container site-header__inner">
        <Link to={sectionLink('home')} aria-label="RMS">
          <Logo size={32} />
        </Link>
        <nav className="site-nav" aria-label="Main">
          {SITE_NAV.map((id) => (
            <Link key={id} to={sectionLink(id)} className={cx(active === id && 'is-active')} aria-current={active === id ? 'location' : undefined}>
              {t(`site.nav.${id}`)}
            </Link>
          ))}
        </nav>
        <div className="site-header__actions">
          <PreferenceControls className="hide-mobile" />
          <ThemeToggle className="show-mobile" />
          <span className="hide-mobile">
            <DropdownMenu
              trigger={(p) => (
                <button type="button" className="btn btn--secondary btn--sm" onClick={p.toggle} aria-expanded={p['aria-expanded']} aria-haspopup="menu" aria-controls={p['aria-controls']}>
                  {t('common.signIn')} <Icon name="chevronDown" size={14} />
                </button>
              )}
              items={[
                { heading: t('site.signInAs') },
                { label: t('site.teamOption'), icon: 'store', onClick: () => navigate('/business/sign-in') },
                { label: t('site.guestOption'), icon: 'user', onClick: () => navigate('/sign-in') },
              ]}
            />
          </span>
          <ButtonLink to="/business/register" size="sm" trailingIcon="arrowRight">
            {t('common.getStarted')}
          </ButtonLink>
          <Button variant="ghost" iconOnly icon={open ? 'x' : 'menu'} label={open ? t('common.closeMenu') : t('common.openMenu')} className="show-below-lg" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen((o) => !o)} />
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" className="container mobile-nav show-below-lg" aria-label="Mobile">
          {SITE_NAV.map((id) => (
            <Link key={id} to={sectionLink(id)} onClick={() => setOpen(false)} className={cx(active === id && 'is-active')}>
              {t(`site.nav.${id}`)}
            </Link>
          ))}
          <hr className="divider" />
          <Link to="/business/sign-in" onClick={() => setOpen(false)}>
            {t('site.teamSignIn')}
          </Link>
          <Link to="/sign-in" onClick={() => setOpen(false)}>
            {t('site.guestSignIn')}
          </Link>
          <Link to="/eat" onClick={() => setOpen(false)}>
            {t('site.findRestaurant')}
          </Link>
          <div className="mobile-nav__prefs">
            <span className="text-sm text-muted">{t('prefs.language')}</span>
            <LanguageSwitcher align="right" />
          </div>
        </nav>
      )}
      <span className="site-header__progress" style={{ transform: `scaleX(${progress})` }} aria-hidden="true" />
    </header>
  )
}

export function SiteFooter() {
  const { t, lang, setLang } = useI18n()
  const cols = [
    [t('site.footer.forRestaurants'), [[t('site.footer.openRestaurant'), '/business/register?as=owner'], [t('site.footer.joinTeam'), '/business/register?as=team'], [t('site.teamSignIn'), '/business/sign-in']]],
    [t('site.footer.forGuests'), [[t('site.findRestaurant'), '/eat/discover'], [t('site.guestSignIn'), '/sign-in'], [t('site.footer.createAccount'), '/register']]],
  ]
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="site-footer__top">
          <div className="site-footer__brand">
            <Link to={sectionLink('home')} aria-label="RMS">
              <Logo size={34} inverted tagline />
            </Link>
            <p>{t('site.footer.blurb')}</p>
          </div>
          {cols.map(([title, links]) => (
            <nav key={title} aria-label={title}>
              <h3>{title}</h3>
              <ul className="site-footer__links">
                {links.map(([label, to]) => (
                  <li key={label}>
                    <Link to={to}>{label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
          <div className="site-footer__help">
            <h3>{t('site.footer.helpTitle')}</h3>
            <p>{t('site.footer.helpBody')}</p>
            <Link to={sectionLink('contact')} className="site-footer__help-link">
              <Icon name="mail" size={16} /> {t('site.footer.helpCta')} <Icon name="arrowRight" size={14} />
            </Link>
            <Link to={sectionLink('faq')} className="site-footer__help-faq">
              {t('site.footer.helpFaq')}
            </Link>
          </div>
        </div>
        <div className="site-footer__bottom">
          <p>
            © {new Date().getFullYear()} RMS. {t('site.footer.rights')}
            <span className="site-footer__sep" aria-hidden="true">·</span>
            <Link to="/design-system" className="site-footer__meta-link">
              {t('site.footer.designSystem')}
            </Link>
          </p>
          <div className="site-footer__bottom-actions">
            <ThemeToggle className="site-footer__theme" />
            <div className="site-footer__langs" role="group" aria-label={t('prefs.language')}>
              {LANGUAGES.map((l) => (
                <button key={l.code} type="button" lang={l.code} aria-pressed={l.code === lang} onClick={() => setLang(l.code)}>
                  {l.label}
                </button>
              ))}
            </div>
            <button type="button" className="site-footer__top-link" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
              {t('common.backToTop')} <Icon name="arrowUp" size={14} />
            </button>
          </div>
        </div>
      </div>
    </footer>
  )
}
