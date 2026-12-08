/*
 * Operational shell shared by the business and platform-admin experiences.
 * Each experience passes its own navigation, header slot and accent, so the
 * two feel related but are never confused.
 */
import { useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Logo } from '../brand/Logo'
import { Avatar, Button, DropdownMenu, Icon, Modal, SearchInput } from '../ui'
import { useTheme } from '../../context/AppContexts'
import { useData } from '../../data/store'
import { cx } from '../../utils/cx'
import { formatRelative, fullName } from '../../utils/format'

function NavGroups({ groups, onNavigate }) {
  return groups.map((group) => (
    <div key={group.label} className="nav-group">
      <p className="nav-group__label">{group.label}</p>
      <ul className="stack" style={{ '--gap': '2px' }}>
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
    </div>
  ))
}

/** Ctrl/⌘+K jumps to any page in the current experience. */
function CommandPalette({ open, onClose, groups }) {
  const [query, setQuery] = useState('')
  const navigate = useNavigate()
  const items = useMemo(() => groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.label }))), [groups])
  const results = items.filter((i) => `${i.label} ${i.group}`.toLowerCase().includes(query.toLowerCase()))
  return (
    <Modal open={open} onClose={onClose} title="Jump to" width={560}>
      <SearchInput
        label="Search pages"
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
        {results.length === 0 && <p className="text-sm text-muted" style={{ padding: 12 }}>No pages match “{query}”.</p>}
      </div>
    </Modal>
  )
}

function NotificationsPanel({ open, onClose, notifications }) {
  return (
    <Modal open={open} onClose={onClose} title="Notifications" variant="drawer" width={420}>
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
        {notifications.length === 0 && <p className="text-muted text-sm">You are all caught up.</p>}
      </ul>
    </Modal>
  )
}

export function AppShell({ groups, sidebarTop, sidebarFooter, variant = 'business', notifications = [], accountLinks = [] }) {
  const { user, actions } = useData()
  const { preference, setPreference } = useTheme()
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
      <aside className={cx('sidebar', mobileOpen && 'is-open')} aria-label="Primary">
        <div className="sidebar__brand">
          <Link to={variant === 'admin' ? '/admin' : '/app'} aria-label={variant === 'admin' ? 'RMS admin overview' : 'RMS dashboard'}>
            <Logo size={28} inverted />
          </Link>
          <Button variant="ghost" size="sm" iconOnly icon="x" label="Close navigation" className="show-below-lg" style={{ color: '#fff' }} onClick={() => setMobileOpen(false)} />
        </div>
        {sidebarTop && <div className="sidebar__workspace">{sidebarTop}</div>}
        <nav className="sidebar__nav">
          <NavGroups groups={groups} onNavigate={() => setMobileOpen(false)} />
        </nav>
        <div className="sidebar__footer">
          {sidebarFooter}
          <Link to="/" className="nav-link" title="Back to RMS website">
            <Icon name="home" />
            <span>Back to website</span>
          </Link>
          <button type="button" className="nav-link" style={{ width: '100%' }} onClick={() => setCollapsed((c) => !c)} aria-pressed={collapsed}>
            <Icon name={collapsed ? 'chevronRight' : 'chevronLeft'} />
            <span>{collapsed ? 'Expand' : 'Collapse sidebar'}</span>
          </button>
        </div>
      </aside>
      {mobileOpen && <div className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-hidden />}

      <div className="shell__main">
        <header className="topbar">
          <Button variant="ghost" iconOnly icon="menu" label="Open navigation" className="show-below-lg" onClick={() => setMobileOpen(true)} />
          <div className="topbar__search">
            <button type="button" className="topbar__search-button" onClick={() => setPaletteOpen(true)}>
              <Icon name="search" size={16} />
              <span className="truncate">Search pages and actions</span>
              <span className="kbd hide-mobile">Ctrl K</span>
            </button>
          </div>
          <div className="topbar__actions">
            <Link to="/" className="btn btn--ghost btn--icon" aria-label="Go to RMS homepage" title="Go to RMS homepage">
              <Icon name="home" />
            </Link>
            <Button
              variant="ghost"
              iconOnly
              icon={preference === 'dark' ? 'sun' : 'moon'}
              label={preference === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              onClick={() => setPreference(preference === 'dark' ? 'light' : 'dark')}
            />
            <Button
              variant="ghost"
              iconOnly
              icon="bell"
              label={`Notifications (${notifications.length})`}
              className={notifications.length ? 'icon-dot' : undefined}
              onClick={() => setNotificationsOpen(true)}
            />
            <DropdownMenu
              trigger={(props) => (
                <button type="button" className="user-chip" onClick={props.toggle} aria-expanded={props['aria-expanded']} aria-haspopup="menu" aria-label="Account menu">
                  <Avatar name={fullName(user)} size={32} />
                  <Icon name="chevronDown" size={14} className="hide-mobile" />
                </button>
              )}
              items={[
                { heading: user?.email },
                ...accountLinks.map((l) => ({ label: l.label, icon: l.icon, onClick: () => navigate(l.to) })),
                { label: 'RMS website', icon: 'home', onClick: () => navigate('/') },
                { divider: true },
                { label: 'Sign out', icon: 'logout', danger: true, onClick: signOut },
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
