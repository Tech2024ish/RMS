import { Logo } from '../../components/brand/Logo'
import { Button, ButtonLink } from '../../components/ui'
import { useI18n } from '../../i18n/I18nProvider'

/** Shown by the app's ErrorBoundary when a screen fails to render. No technical details: they go to the console. */
export default function RenderError({ onRetry }) {
  const { t } = useI18n()
  return (
    <main id="main" className="container" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
      <div className="stack" style={{ '--gap': '16px', alignItems: 'center' }}>
        <Logo size={36} />
        <h1 style={{ fontSize: 'var(--text-2xl)' }}>{t('ui.renderError.title')}</h1>
        <p className="text-muted">{t('ui.renderError.body')}</p>
        <div className="row row--wrap" style={{ justifyContent: 'center' }}>
          <Button icon="refresh" onClick={onRetry}>
            {t('ui.renderError.retry')}
          </Button>
          <ButtonLink to="/" variant="secondary">
            {t('ui.notFound.home')}
          </ButtonLink>
        </div>
      </div>
    </main>
  )
}
