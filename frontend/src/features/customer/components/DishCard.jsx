import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Button, Icon, useToast } from '../../../components/ui'
import { attempt, useData } from '../../../data/store'
import { formatMoney } from '../../../utils/format'
import { useT } from '../../../i18n/I18nProvider'
import { cx } from '../../../utils/cx'

/** Saves the dish to the guest's favourites; guests who are not signed in are sent to sign in. */
function DishFavoriteButton({ dish }) {
  const { user, session, actions } = useData()
  const { k } = useT('customer.restaurant')
  const toast = useToast()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const active = Boolean(user?.favoriteDishes?.includes(dish.id))
  return (
    <button
      type="button"
      className={cx('dish-tile__fav', active && 'is-active')}
      aria-pressed={active}
      aria-label={active ? k('unsaveDish', { name: dish.name }) : k('saveDish', { name: dish.name })}
      onClick={() => {
        if (session?.experience !== 'customer') return navigate('/sign-in', { state: { from: `${pathname}#dish-${dish.id}` } })
        attempt(() => actions.toggleFavoriteDish(dish.id), { toast, success: active ? k('dishUnsaved') : k('dishSaved') })
      }}
    >
      <Icon name="heart" size={18} />
    </button>
  )
}

/**
 * A dish on the guest menu: photo, stock badge, heart, name, description, price and add button.
 * On the Favourites page `restaurant` ({ id, name }) links to where the dish comes from and
 * `currency` is that restaurant's. `orderable={false}` (the restaurant is not taking online
 * orders) keeps the dish browsable without an add button.
 */
export function DishCard({ dish, count, onOpen, restaurant, currency, orderable = true }) {
  const { k } = useT('customer.restaurant')
  const available = dish.is_available
  const canAdd = available && orderable
  return (
    <article id={`dish-${dish.id}`} className={cx('dish-tile', !available && 'is-sold-out')} aria-labelledby={`dish-name-${dish.id}`}>
      <div className="dish-tile__media">
        <button type="button" className="dish-tile__photo" onClick={onOpen} disabled={!available} tabIndex={-1} aria-hidden>
          {dish.image ? <img src={dish.image} alt="" loading="lazy" decoding="async" /> : <Icon name="utensils" size={36} />}
        </button>
        <span className={cx('dish-tile__stock', available ? 'is-in' : 'is-out')}>{available ? k('inStock') : k('outOfStock')}</span>
        <DishFavoriteButton dish={dish} />
      </div>
      <div className="dish-tile__body">
        <h3 id={`dish-name-${dish.id}`} className="dish-tile__name">
          {dish.name}
          {count > 0 && (
            <span className="in-cart">
              <span aria-hidden>{count}</span>
              <span className="sr-only">{k('inCart', { count })}</span>
            </span>
          )}
        </h3>
        {restaurant && (
          <Link to={`/eat/r/${restaurant.id}`} className="dish-tile__from">
            <Icon name="store" size={14} /> {restaurant.name}
          </Link>
        )}
        {dish.description && <p className="dish-tile__desc">{dish.description}</p>}
        <p className="dish-tile__price">{formatMoney(dish.price, currency ? { currency } : undefined)}</p>
        {orderable || !available ? (
          <Button block icon={canAdd ? 'cart' : undefined} disabled={!canAdd} onClick={onOpen} aria-describedby={`dish-name-${dish.id}`}>
            {canAdd ? k('addToCart') : k('outOfStock')}
          </Button>
        ) : (
          <Button block variant="secondary" onClick={onOpen} aria-describedby={`dish-name-${dish.id}`}>
            {k('viewDish')}
          </Button>
        )}
      </div>
    </article>
  )
}
