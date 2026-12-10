import { Logo } from '../../components/brand/Logo'
import { ButtonLink } from '../../components/ui'
import { useI18n } from '../../i18n/I18nProvider'

export default function NotFound() {
  const { t } = useI18n()
  return (
    <main id="main" className="container" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
      <div className="stack" style={{ '--gap': '16px', alignItems: 'center' }}>
        <Logo size={36} />
        <p className="display" style={{ fontSize: 96, lineHeight: 1, color: 'var(--color-primary)' }}>404</p>
        <h1 style={{ fontSize: 'var(--text-2xl)' }}>{t('ui.notFound.title')}</h1>
        <p className="text-muted">{t('ui.notFound.body')}</p>
        <div className="row row--wrap" style={{ justifyContent: 'center' }}>
          <ButtonLink to="/">{t('ui.notFound.home')}</ButtonLink>
          <ButtonLink to="/eat" variant="secondary">
            {t('site.findRestaurant')}
          </ButtonLink>
        </div>
      </div>
    </main>
  )
}
