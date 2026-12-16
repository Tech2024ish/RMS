/*
 * "Recommended for you" on the home page: restaurants matching the cuisines the guest saved
 * or has ordered before, then popular ones. Signed-out guests see the popular ones.
 */
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useData } from '../../../data/store'
import { publicRestaurants } from '../../../data/selectors'
import { useT } from '../../../i18n/I18nProvider'
import { cuisineLabel } from '../../shared/cuisines'
import { recommend } from '../lib/discovery'
import { LoadFailed, OpenStatus, RestaurantGridSkeleton } from './GuestUI'
import { Media, priceLevel, Rating } from './RestaurantCard'

export function Recommendations() {
  const { db, version, user, session, actions } = useData()
  const { k } = useT('customer.recommended')
  const isCustomer = session?.experience === 'customer'

  const picks = useMemo(() => {
    const orderedFrom = isCustomer ? [...new Set(db.orders.filter((o) => o.customer_id === user.id).map((o) => o.restaurant_id))] : []
    return recommend(publicRestaurants(db), { cuisines: user?.preferences?.cuisines ?? [], orderedFrom }, 6)
  }, [db, version, user, isCustomer]) // eslint-disable-line react-hooks/exhaustive-deps

  const personal = picks.some((p) => p.reason !== 'popular')
  let body
  if (!db.restaurantsLoaded) body = db.restaurantsError ? <LoadFailed onRetry={() => actions.loadRestaurants().catch(() => {})} /> : <RestaurantGridSkeleton count={3} scroll />
  else if (!picks.length) return null
  else {
    body = (
      <ul className="rec-list">
        {picks.map(({ restaurant: r, reason }) => (
          <li key={r.id}>
            <Link to={`/eat/r/${r.id}`} className="rec-card">
              <span className="rec-card__media">
                <Media src={r.image} />
              </span>
              <span className="rec-card__body">
                <span className="rec-card__top">
                  <span className="strong truncate">{r.name}</span>
                  <Rating value={r.rating} />
                </span>
                <span className="rec-card__meta">{[cuisineLabel(r.cuisine), priceLevel(r.price_level), r.neighborhood].filter(Boolean).join(' · ')}</span>
                {r.description && <span className="rec-card__desc">{r.description}</span>}
                <span className="rec-card__foot">
                  <OpenStatus hours={r.settings?.hours} />
                  <span className={`rec-card__reason is-${reason}`}>{k(`reason.${reason}`, { cuisine: cuisineLabel(r.cuisine) })}</span>
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section className="c-section" aria-labelledby="recommended-title">
      <div className="c-section__head">
        <div>
          <h2 id="recommended-title" className="c-section__title">{k('title')}</h2>
          <p className="text-sm text-muted">{isCustomer ? (personal ? k('personal') : k('noTastes')) : k('signedOut')}</p>
        </div>
        {isCustomer ? (
          <Link to="/eat/profile" className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
            {k('editTastes')}
          </Link>
        ) : (
          <Link to="/sign-in" state={{ from: '/eat' }} className="text-sm strong" style={{ color: 'var(--color-primary)' }}>
            {k('signIn')}
          </Link>
        )}
      </div>
      {body}
    </section>
  )
}
