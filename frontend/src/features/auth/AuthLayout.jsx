import { Link } from 'react-router-dom'
import { Logo } from '../../components/brand/Logo'
import { Icon, PreferenceControls } from '../../components/ui'
import { useI18n } from '../../i18n/I18nProvider'

// Quote and author text live in the locale files under auth.<variant>.
const ASIDE_IMAGES = {
  business: 'https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=1400&q=70',
  customer: 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1400&q=70',
  admin: null,
}

export function AuthLayout({ variant = 'business', children, aside }) {
  const { t } = useI18n()
  const image = ASIDE_IMAGES[variant]
  return (
    <div className="auth">
      <div className="auth__panel">
        <div className="row row--between">
          <Link to={variant === 'customer' ? '/eat' : '/'} aria-label="RMS">
            <Logo size={30} tagline />
          </Link>
          <div className="row" style={{ '--gap': '4px' }}>
            {variant !== 'admin' && (
              <Link to="/" className="text-sm text-muted row hide-mobile" style={{ '--gap': '6px', marginRight: 8 }}>
                <Icon name="arrowLeft" size={16} /> {t('common.backToSite')}
              </Link>
            )}
            <PreferenceControls compactLanguage />
          </div>
        </div>
        <main id="main" className="auth__form">
          {children}
        </main>
        <p className="secure-note">
          <Icon name="lock" size={14} /> {t('auth.encrypted')} · <Link to="/" style={{ textDecoration: 'underline' }}>{t('auth.privacy')}</Link> ·{' '}
          <Link to="/" style={{ textDecoration: 'underline' }}>{t('auth.terms')}</Link>
        </p>
      </div>
      <aside className={`auth__aside auth__aside--${variant}`} aria-hidden="true">
        {image && <img className="auth__aside-image" src={image} alt="" onError={(e) => (e.currentTarget.style.display = 'none')} />}
        {aside ?? (
          <div className="stack" style={{ '--gap': '16px' }}>
            {variant === 'admin' && <Icon name="shield" size={40} />}
            <p className="auth__quote">{t(`auth.${variant}.quote`)}</p>
            <p style={{ opacity: 0.75 }}>{t(`auth.${variant}.author`)}</p>
          </div>
        )}
      </aside>
    </div>
  )
}
