import { ButtonLink, EmptyState, PageHeader } from '../../../components/ui'
import { useData } from '../../../data/store'
import { publicRestaurants } from '../../../data/selectors'
import { RestaurantCard } from '../components/RestaurantCard'
import { useT } from '../../../i18n/I18nProvider'

export default function Favorites() {
  const { db, user } = useData()
  const { t, k } = useT('customer.favorites')
  const favorites = publicRestaurants(db).filter((r) => user.favorites?.includes(r.id))
  return (
    <>
      <PageHeader title={t('customer.nav.favorites')} description={k('description')} />
      {favorites.length ? (
        <div className="r-grid">
          {favorites.map((r) => (
            <RestaurantCard key={r.id} restaurant={r} />
          ))}
        </div>
      ) : (
        <EmptyState icon="heart" title={k('none')} body={k('noneBody')} action={<ButtonLink to="/eat/discover">{t('customer.discover.title')}</ButtonLink>} />
      )}
    </>
  )
}
