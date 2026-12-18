import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Icon, StarIcon, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatNumber } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { translate } from '../../../i18n/runtime'
import { cuisineLabel } from '../../shared/cuisines'
import { OpenStatus } from './GuestUI'

/** Restaurant photo with a branded fallback when the image is missing or fails. */
export function Media({ src, alt = '', icon = 'utensils' }) {
  const [failed, setFailed] = useState(false)
  if (!src || failed) {
    return (
      <div className="media-fallback" aria-hidden>
        <Icon name={icon} size={28} />
      </div>
    )
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
}

export const priceLevel = (n) => '$'.repeat(n)

export function Rating({ value, count }) {
  if (!value) return <span className="text-subtle">{translate('customer.card.new')}</span>
  return (
    <span className="rating">
      <StarIcon />
      {value.toFixed(1)}
      {count !== undefined && <span className="text-subtle" style={{ fontWeight: 400 }}>({formatNumber(count)})</span>}
    </span>
  )
}

export function FavoriteButton({ restaurant }) {
  const { user, session, actions } = useData()
  const { k } = useT('customer.card')
  const toast = useToast()
  const navigate = useNavigate()
  const active = Boolean(user?.favorites?.includes(restaurant.id))
  return (
    <button
      type="button"
      className="r-card__fav"
      aria-pressed={active}
      aria-label={active ? k('unsave', { name: restaurant.name }) : k('save', { name: restaurant.name })}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (session?.experience !== 'customer') return navigate('/sign-in', { state: { from: '/eat/favorites' } })
        attempt(() => actions.toggleFavorite(restaurant.id), { toast, success: active ? k('unsaved') : k('saved') })
      }}
    >
      <Icon name="heart" size={18} />
    </button>
  )
}

export function RestaurantCard({ restaurant }) {
  const { k } = useT('customer.card')
  const meta = [cuisineLabel(restaurant.cuisine), priceLevel(restaurant.price_level), restaurant.neighborhood].filter(Boolean)
  return (
    <Link to={`/eat/r/${restaurant.id}`} className="r-card">
      <div className="r-card__media">
        <Media src={restaurant.image} />
        <FavoriteButton restaurant={restaurant} />
      </div>
      <div className="r-card__body">
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <h3 className="r-card__title truncate">{restaurant.name}</h3>
          <Rating value={restaurant.rating} count={restaurant.review_count || undefined} />
        </div>
        <p className="r-card__meta">
          {meta.map((m, i) => (
            <span key={i} className={i ? 'dot-sep' : undefined}>{m}</span>
          ))}
        </p>
        <OpenStatus hours={restaurant.settings?.hours} className="r-card__status" />
        <p className="r-card__services">
          {restaurant.accepts_online_orders !== false && (
            <span>
              <Icon name="bag" size={14} /> {k('ordersOnline')}
            </span>
          )}
          {restaurant.accepts_reservations && (
            <span>
              <Icon name="calendar" size={14} /> {k('takesBookings')}
            </span>
          )}
        </p>
      </div>
    </Link>
  )
}
