import { Logo } from '../../components/brand/Logo'
import { ButtonLink } from '../../components/ui'

export default function NotFound() {
  return (
    <main id="main" className="container" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', textAlign: 'center' }}>
      <div className="stack" style={{ '--gap': '16px', alignItems: 'center' }}>
        <Logo size={36} />
        <p className="display" style={{ fontSize: 96, lineHeight: 1, color: 'var(--color-primary)' }}>404</p>
        <h1 style={{ fontSize: 'var(--text-2xl)' }}>This table isn’t on our floor plan</h1>
        <p className="text-muted">The page you are looking for has moved or never existed.</p>
        <div className="row row--wrap" style={{ justifyContent: 'center' }}>
          <ButtonLink to="/">Go to homepage</ButtonLink>
          <ButtonLink to="/eat" variant="secondary">
            Find a restaurant
          </ButtonLink>
        </div>
      </div>
    </main>
  )
}
