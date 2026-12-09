import { Button } from './Button'
import { Alert, EmptyState, PageLoader } from './Display'

/**
 * Loading and error handling for data from `useResource`/`useQuery`
 * ({ data, loading, error, reload }). Renders children once data exists. A
 * failed reload keeps the last data on screen with a warning.
 */
export function QueryState({ query, label = 'this page', loader, children }) {
  const retry = (
    <Button variant="secondary" size="sm" icon="refresh" loading={query.loading} onClick={query.reload}>
      Try again
    </Button>
  )
  if (query.data === undefined) {
    if (query.error) return <EmptyState icon="alert" title={`Could not load ${label}`} body={query.error.message} action={retry} />
    return loader ?? <PageLoader label={`Loading ${label}`} />
  }
  return (
    <>
      {query.error && (
        <div style={{ marginBottom: 16 }}>
          <Alert tone="warning" title={`Showing the last loaded ${label}`}>
            <div className="row" style={{ '--gap': '12px', flexWrap: 'wrap' }}>
              <span>{query.error.message}</span>
              {retry}
            </div>
          </Alert>
        </div>
      )}
      {children}
    </>
  )
}
