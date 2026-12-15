import { useNavigate } from 'react-router-dom'
import { ButtonLink, EmptyState, PageHeader } from '../../../components/ui'
import { useData } from '../../../data/store'
import { publicRestaurants } from '../../../data/selectors'
import { RestaurantCard } from '../components/RestaurantCard'
import { DishCard } from '../components/DishCard'
import { useT } from '../../../i18n/I18nProvider'

export default function Favorites() {
  const { db, user } = useData()
  const { t, k } = useT('customer.favorites')
  const navigate = useNavigate()
  const favorites = publicRestaurants(db).filter((r) => user.favorites?.includes(r.id))
  const dishes = user.savedDishes ?? []
  // Dishes are added to the cart on their restaurant's page, in that restaurant's currency.
  const openDish = (dish) => navigate(`/eat/r/${dish.restaurant_id}#dish-${dish.id}`, { state: { openDish: dish.id } })
  return (
    <>
      <PageHeader title={t('customer.nav.favorites')} description={k('description')} />
      {favorites.length || dishes.length ? (
        <div className="stack" style={{ '--gap': 'var(--space-8, 32px)' }}>
          {favorites.length > 0 && (
            <section aria-labelledby="fav-restaurants">
              <h2 id="fav-restaurants" className="menu-section__title">{k('restaurants')}</h2>
              <div className="r-grid" style={{ marginTop: 'var(--space-4)' }}>
                {favorites.map((r) => (
                  <RestaurantCard key={r.id} restaurant={r} />
                ))}
              </div>
            </section>
          )}
          {dishes.length > 0 && (
            <section aria-labelledby="fav-dishes">
              <h2 id="fav-dishes" className="menu-section__title">{k('dishes')}</h2>
              <div className="dish-list">
                {dishes.map((d) => (
                  <DishCard key={d.id} dish={d} restaurant={{ id: d.restaurant_id, name: d.restaurant_name }} currency={d.currency} onOpen={() => openDish(d)} />
                ))}
              </div>
            </section>
          )}
        </div>
      ) : (
        <EmptyState icon="heart" title={k('none')} body={k('noneBody')} action={<ButtonLink to="/eat/discover">{t('customer.discover.title')}</ButtonLink>} />
      )}
    </>
  )
}
