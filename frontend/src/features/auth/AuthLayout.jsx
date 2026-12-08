import { Link } from 'react-router-dom'
import { Logo } from '../../components/brand/Logo'
import { Icon } from '../../components/ui'

const ASIDES = {
  business: {
    image: 'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=1400&q=70',
    quote: '“We stopped juggling three tools. Orders, bookings and stock now live in one place, and Friday service finally feels calm.”',
    author: 'Amara Okafor, owner of Olea Kitchen & Bar',
  },
  customer: {
    image: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1400&q=70',
    quote: 'Discover the city’s best tables, order ahead and book in seconds.',
    author: 'RMS for guests',
  },
  admin: {
    image: null,
    quote: 'Platform administration',
    author: 'Restricted to authorised RMS staff. All activity is logged.',
  },
}

export function AuthLayout({ variant = 'business', children, aside }) {
  const content = ASIDES[variant]
  return (
    <div className="auth">
      <div className="auth__panel">
        <div className="row row--between">
          <Link to={variant === 'customer' ? '/eat' : '/'} aria-label="RMS home">
            <Logo size={30} />
          </Link>
          {variant !== 'admin' && (
            <Link to="/" className="text-sm text-muted row" style={{ '--gap': '6px' }}>
              <Icon name="arrowLeft" size={16} /> Back to site
            </Link>
          )}
        </div>
        <main id="main" className="auth__form">
          {children}
        </main>
        <p className="secure-note">
          <Icon name="lock" size={14} /> Encrypted connection · <Link to="/" style={{ textDecoration: 'underline' }}>Privacy</Link> ·{' '}
          <Link to="/" style={{ textDecoration: 'underline' }}>Terms</Link>
        </p>
      </div>
      <aside className={`auth__aside auth__aside--${variant}`} aria-hidden="true">
        {content.image && <img className="auth__aside-image" src={content.image} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} />}
        {aside ?? (
          <div className="stack" style={{ '--gap': '16px' }}>
            {variant === 'admin' && <Icon name="shield" size={40} />}
            <p className="auth__quote">{content.quote}</p>
            <p style={{ opacity: 0.75 }}>{content.author}</p>
          </div>
        )}
      </aside>
    </div>
  )
}
