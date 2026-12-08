import { ButtonLink, EmptyState, PageHeader } from '../../../components/ui'
import { useData } from '../../../data/store'
import { publicRestaurants } from '../../../data/selectors'
import { RestaurantCard } from '../components/RestaurantCard'

export default function Favorites() {
  const { db, user } = useData()
  const favorites = publicRestaurants(db).filter((r) => user.favorites?.includes(r.id))
  return (
    <>
      <PageHeader title="Favorites" description="Restaurants you have saved." />
      {favorites.length ? (
        <div className="r-grid">
          {favorites.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      ) : (
        <EmptyState icon="heart" title="No favorites yet" body="Tap the heart on any restaurant to save it here." action={<ButtonLink to="/eat/discover">Discover restaurants</ButtonLink>} />
      )}
    </>
  )
}
