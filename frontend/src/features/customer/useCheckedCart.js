import { useEffect, useMemo } from 'react'
import { useCart } from '../../context/AppContexts'
import { useData } from '../../data/store'
import { menuItems, publicRestaurants } from '../../data/selectors'
import { reconcileCart } from './lib/cart'

/**
 * The cart compared with its restaurant's live menu (read again on every visit), so sold-out
 * or removed dishes and changed prices show before the guest places the order.
 */
export function useCheckedCart() {
  const cart = useCart()
  const { db, version, actions } = useData()
  const rid = cart.restaurantId
  const { loadMenu } = actions
  useEffect(() => {
    if (rid) loadMenu?.(rid).catch(() => {})
  }, [loadMenu, rid])

  return useMemo(() => {
    const restaurant = publicRestaurants(db).find((r) => r.id === rid) ?? null
    const loaded = Boolean(rid && db.menusLoaded?.[rid])
    const check = reconcileCart(cart.lines, loaded ? menuItems(db, rid) : null)
    const closed = Boolean(db.restaurantsLoaded && (!restaurant || restaurant.accepts_online_orders === false))
    return {
      cart,
      restaurant,
      check,
      menuFailed: Boolean(rid && db.menuErrors?.[rid] && !loaded),
      retry: () => loadMenu?.(rid).catch(() => {}),
      /** Online ordering switched off, or the restaurant is no longer listed. */
      closed,
      /** Menu checked, every dish orderable and the restaurant taking orders. */
      ready: check.checked && !check.problems.length && check.count > 0 && !closed,
    }
  }, [cart, db, version, rid, loadMenu]) // eslint-disable-line react-hooks/exhaustive-deps
}
