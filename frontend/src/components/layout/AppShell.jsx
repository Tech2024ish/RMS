/*
 * Operational shell shared by the business and platform-admin experiences.
 * Each experience passes its own navigation, header slot and accent, so the
 * two feel related but are never confused.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from '../brand/Logo'
import { Avatar, Button, DropdownMenu, Icon, LanguageSwitcher, Modal, SearchInput, ThemeToggle } from '../ui'
import { useI18n } from '../../i18n/I18nProvider'
import { useData } from '../../data/store'
import { cx } from '../../utils/cx'
import { formatRelative, fullName } from '../../utils/format'

const isActiveItem = (item, pathname) =>
  item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)

/**
 * Groups with several pages fold open one at a time (an accordion), and the group
 * holding the current page opens on its own, so the sidebar stays short.
 * One-page groups stay flat, and the collapsed icon rail always shows every page.
 */
function NavGroups({ groups, onNavigate, collapsed }) {
  const { pathname } = useLocation()
  const activeLabel = groups.find((g) => g.items.some((i) => isActiveItem(i, pathname)))?.label ?? null
  const [openLabel, setOpenLabel] = useState(activeLabel)
  // Moving to a page in another group opens that group (state adjusted during render).
  const [seenActive, setSeenActive] = useState(activeLabel)
  if (activeLabel !== seenActive) {
    setSeenActive(activeLabel)
    if (activeLabel) setOpenLabel(activeLabel)
  }

  const links = (group, id) => (
    <ul id={id} className="stack" style={{ '--gap': '2px' }}>
      {group.items.map((item) => (
        <li key={item.to}>
          <NavLink to={item.to} end={item.end} className="nav-link" onClick={onNavigate} title={item.label}>
            <Icon name={item.icon} />
            <span>{item.label}</span>
            {item.count ? <span className="nav-link__count">{item.count}</span> : null}
          </NavLink>
        </li>
      ))}
    </ul>
  )

  return groups.map((group, index) => {
    const id = `nav-group-${index}`
    if (collapsed || group.items.length < 2) {
      return (
        <div key={group.label} className="nav-group">
          <p className="nav-group__label">{group.label}</p>
          {links(group, id)}
        </div>
      )
    }
    const open = openLabel === group.label
    const pending = group.items.reduce((sum, item) => sum + (item.count || 0), 0)
    return (
      <div key={group.label} className={cx('nav-group', 'nav-group--folding', open && 'is-open', group.label === activeLabel && 'has-active')}>
        <button
          type="button"
          className="nav-group__toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpenLabel(open ? null : group.label)}
        >
          <span>{group.label}</span>
          {!open && pending ? <span className="nav-link__count">{pending}</span> : null}
          <Icon name="chevronDown" size={14} className="nav-group__chevron" />
        </button>
        {open && links(group, id)}
      </div>
    )
  })
}

/** Ctrl/⌘+K jumps to any page in the current experience. */
function CommandPalette({ open, onClose, groups }) {
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const { t } = useI18n()
  const items = useMemo(() => groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))), [groups])
  const results = items.filter((i) => `${i.label} ${i.group}`.toLowerCase().includes(query.toLowerCase()))
  return (
    <Modal open={open} onClose={onClose} title={t('shell.jumpTo')} width={560}>
      <SearchInput
        label={t('shell.searchPages')}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        data-autofocus
        onKeyDown={(e) => {
          if (e.key === 'Enter' && results[0]) {
            navigate(results[0].to)
            onClose()
          }
        }}
      />
      <div className="command-results">
        {results.map((r) => (
          <Link key={r.to} to={r.to} onClick={onClose}>
            <Icon name={r.icon} />
            <span className="spacer">{r.label}</span>
            <span className="text-xs text-subtle">{r.group}</span>
          </Link>
        ))}
        {results.length === 0 && <p className="text-sm text-muted" style={{ padding: 12 }}>{t('shell.noMatch', { query })}</p>}
      </div>
    </Modal>
  )
}

function NotificationsPanel({ open, onClose, notifications }) {
  const { t } = useI18n()
  return (
    <Modal open={open} onClose={onClose} title={t('shell.notifications')} variant="drawer" width={420}>
      <ul className="notification-list">
        {notifications.map((n) => (
          <li key={n.id}>
            <span className="stat__icon" style={{ color: n.tone ? `var(--color-${n.tone})` : undefined }}>
              <Icon name={n.icon} />
            </span>
            <div>
              {n.to ? (
                <Link to={n.to} onClick={onClose} className="strong text-sm">
                  {n.title}
                </Link>
              ) : (
                <p className="strong text-sm">{n.title}</p>
              )}
              <p className="text-sm text-muted">{n.body}</p>
              {n.at && <p className="text-xs text-subtle">{formatRelative(n.at)}</p>}
            </div>
          </li>
        ))}
        {notifications.length === 0 && <p className="text-muted text-sm">{t('shell.caughtUp')}</p>}
      </ul>
    </Modal>
  )
}

export function AppShell({ groups, sidebarTop, sidebarFooter, variant = 'business', notifications = [], accountLinks = [] }) {
  const { user, actions } = useData()
  const { t } = useI18n()
  const navigate = useNavigate()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const signOut = () => {
    actions.logout()
    navigate(variant === 'admin' ? '/admin/sign-in' : '/business/sign-in')
  }

  return (
    <div className={cx('shell', `shell--${variant}`, collapsed && 'shell--collapsed')}>
      <aside className={cx('sidebar', mobileOpen && 'is-open')} aria-label={t('shell.primary')}>
        <div className="sidebar__brand">
          <Link to={variant === 'admin' ? '/admin' : '/app'} aria-label={variant === 'admin' ? 'RMS admin overview' : 'RMS dashboard'}>
            <Logo size={28} inverted />
          </Link>
          <Button variant="ghost" size="sm" iconOnly icon="x" label={t('shell.closeNav')} className="show-below-lg" style={{ color: '#fff' }} onClick={() => setMobileOpen(false)} />
        </div>
        {sidebarTop && <div className="sidebar__workspace">{sidebarTop}</div>}
        <nav className="sidebar__nav">
          <NavGroups groups={groups} collapsed={collapsed} onNavigate={() => setMobileOpen(false)} />
        </nav>
        <div className="sidebar__footer">
          {sidebarFooter}
          <Link to="/" className="nav-link" title={t('common.backToWebsite')}>
            <Icon name="home" />
            <span>{t('common.backToWebsite')}</span>
          </Link>
          <button type="button" className="nav-link" style={{ width: '100%' }} onClick={() => setCollapsed((c) => !c)} aria-pressed={collapsed}>
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} />
            <span>{collapsed ? t('shell.expand') : t('shell.collapse')}</span>
          </button>
        </div>
      </aside>
      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden />}

      <div className="shell__main">
        <header className="topbar">
          <Button variant="ghost" iconOnly icon="menu" label={t('shell.openNav')} className="show-below-lg" onClick={() => setMobileOpen(true)} />
          <div className="topbar__search">
            <button type="button" className="topbar__search-button" onClick={() => setPaletteOpen(true)}>
              <Icon name="search" size={16} />
              <span className="truncate">{t('shell.search')}</span>
              <span className="kbd hide-mobile">Ctrl K</span>
            </button>
          </div>
          <div className="topbar__actions">
            <Link to="/" className="btn btn--ghost btn--icon hide-mobile" aria-label={t('common.goHome')} title={t('common.goHome')}>
              <Icon name="home" />
            </Link>
            <LanguageSwitcher compact />
            <ThemeToggle />
            <Button
              variant="ghost"
              iconOnly
              icon="bell"
              label={t('shell.notificationsCount', { count: notifications.length })}
              className={notifications.length ? 'icon-dot' : undefined}
              onClick={() => setNotificationsOpen(true)}
            />
            <DropdownMenu
              trigger={(props) => (
                <button type="button" className="user-chip" onClick={props.toggle} aria-expanded={props['aria-expanded']} aria-haspopup="menu" aria-label={t('common.accountMenu')}>
                  <Avatar name={fullName(user)} size={32} />
                  <Icon name="chevronDown" size={14} className="hide-mobile" />
                </button>
              )}
              items={[
                { heading: user?.email },
                ...accountLinks.map((l) => ({ label: l.label, icon: l.icon, onClick: () => navigate(l.to) })),
                { label: t('common.website'), icon: 'home', onClick: () => navigate('/') },
                { divider: true },
                { label: t('common.signOut'), icon: 'logout', danger: true, onClick: signOut },
              ]}
            />
          </div>
        </header>
        <main id="main" className="content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} groups={groups} />
      <NotificationsPanel open={notificationsOpen} onClose={() => setNotificationsOpen(false)} notifications={notifications} />
    </div>
  )
}
