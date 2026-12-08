/* Header and footer for public pages. */
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../brand/Logo'
import { Button, ButtonLink, DropdownMenu, Icon } from '../ui'
import { cx } from '../../utils/cx'

/*
 * Section links are written as "/#id" so they work from every public page:
 * on the landing page they scroll, anywhere else they return to the landing
 * page first (App.jsx scrolls to the hash once the page has rendered).
 */
export const SITE_NAV = [
  ['Home', 'home'],
  ['Features', 'features'],
  ['How it works', 'how-it-works'],
  ['About', 'about'],
  ['FAQ', 'faq'],
  ['Contact', 'contact'],
]

const sectionLink = (id) => ({ pathname: '/', hash: `#${id}` })

/** Tracks which landing-page section is on screen so the nav can highlight it. */
function useActiveSection(enabled) {
  const [active, setActive] = useState('home')
  useEffect(() => {
    if (!enabled) return undefined
    const sections = SITE_NAV.map(([, id]) => document.getElementById(id)).filter(Boolean)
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
        <Link to={sectionLink('home')} aria-label="RMS home">
          <Logo size={32} />
        </Link>
        <nav className="site-nav" aria-label="Main">
          {SITE_NAV.map(([label, id]) => (
            <Link key={id} to={sectionLink(id)} className={cx(active === id && 'is-active')} aria-current={active === id ? 'location' : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="site-header__actions">
          <span className="hide-mobile">
            <DropdownMenu
              trigger={(p) => (
                <button type="button" className="btn btn--secondary btn--sm" onClick={p.toggle} aria-expanded={p['aria-expanded']} aria-haspopup="menu" aria-controls={p['aria-controls']}>
                  Sign in <Icon name="chevronDown" size={14} />
                </button>
              )}
              items={[
                { heading: 'Sign in as' },
                { label: 'Restaurant team (owner, manager, staff)', icon: 'store', onClick: () => navigate('/business/sign-in') },
                { label: 'Guest (book and order)', icon: 'user', onClick: () => navigate('/sign-in') },
              ]}
            />
          </span>
          <ButtonLink to="/business/register" size="sm" trailingIcon="arrowRight">
            Get started
          </ButtonLink>
          <Button variant="ghost" iconOnly icon={open ? 'x' : 'menu'} label={open ? 'Close menu' : 'Open menu'} className="show-below-lg" aria-expanded={open} aria-controls="mobile-nav" onClick={() => setOpen((o) => !o)} />
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" className="container mobile-nav show-below-lg" aria-label="Mobile">
          {SITE_NAV.map(([label, id]) => (
            <Link key={id} to={sectionLink(id)} onClick={() => setOpen(false)} className={cx(active === id && 'is-active')}>
              {label}
            </Link>
          ))}
          <hr className="divider" />
          <Link to="/business/sign-in" onClick={() => setOpen(false)}>
            Restaurant team sign in
          </Link>
          <Link to="/sign-in" onClick={() => setOpen(false)}>
            Guest sign in
          </Link>
          <Link to="/eat" onClick={() => setOpen(false)}>
            Find a restaurant
          </Link>
        </nav>
      )}
      <span className="site-header__progress" style={{ transform: `scaleX(${progress})` }} aria-hidden="true" />
    </header>
  )
}

export function SiteFooter() {
  const cols = [
    ['Product', [['Features', sectionLink('features')], ['How it works', sectionLink('how-it-works')], ['FAQ', sectionLink('faq')], ['Design system', '/design-system']]],
    ['For restaurants', [['Open a restaurant', '/business/register?as=owner'], ['Join your team', '/business/register?as=team'], ['Team sign in', '/business/sign-in'], ['Who RMS is for', sectionLink('about')]]],
    ['For guests', [['Find a restaurant', '/eat/discover'], ['Guest sign in', '/sign-in'], ['Create an account', '/register']]],
  ]
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="site-footer__top">
          <div className="site-footer__brand">
            <Link to={sectionLink('home')} aria-label="RMS home">
              <Logo size={34} inverted />
            </Link>
            <p>Restaurant Management System. Orders, reservations, tables, menus, inventory, payments and reports in one place.</p>
            <a className="site-footer__mail" href="mailto:hello@rms.example">
              <Icon name="mail" size={16} /> hello@rms.example
            </a>
          </div>
          {cols.map(([title, links]) => (
            <div key={title}>
              <h3>{title}</h3>
              <ul>
                {links.map(([label, to]) => (
                  <li key={label}>
                    <Link to={to}>{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="site-footer__bottom">
          <p>© {new Date().getFullYear()} RMS. All rights reserved.</p>
          <button type="button" className="site-footer__top-link" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            Back to top <Icon name="arrowUp" size={14} />
          </button>
        </div>
      </div>
    </footer>
  )
}
