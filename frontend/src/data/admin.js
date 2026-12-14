/*
 * API-backed data for the platform admin console (/admin).
 * ---------------------------------------------------------------------------
 * Reads /api/v1/admin/* (platform administrators only) into a cache with the
 * collection shapes the admin screens use. Long histories (orders, payments,
 * bookings, audit) are loaded for a recent window, not since the beginning.
 */
import { api } from './api.js'
import { mapRestaurant } from './remote.js'

/** How far back the console loads order, payment and booking history. */
export const ADMIN_HISTORY_DAYS = 180
const AUDIT_DAYS = 90

export const createAdminDb = () => ({
  users: [],
  restaurants: [],
  memberships: [],
  orders: [],
  payments: [],
  refunds: [],
  reservations: [],
  audit: [],
  security: [],
  messages: [],
  reviews: [],
  categories: [],
  items: [],
  tables: [],
  inventory: [],
  movements: [],
  settings: null,
  health: null,
  loaded: false,
  loading: false,
  error: '',
})

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)

export function createAdminActions(getDb, commit) {
  const db = getDb

  async function loadAll() {
    db().loading = true
    db().error = ''
    commit()
    try {
      const since = daysAgo(ADMIN_HISTORY_DAYS)
      const [users, restaurants, memberships, orders, payments, refunds, reservations, audit, security, messages, reviews, settings] = await Promise.all([
        api.getAll('/admin/users/'),
        api.getAll('/admin/restaurants/'),
        api.getAll('/admin/memberships/'),
        api.getAll('/admin/orders/', { since }),
        api.getAll('/admin/payments/', { since }),
        api.getAll('/admin/refunds/', { since }),
        api.getAll('/admin/reservations/', { since }),
        api.getAll('/admin/audit-events/', { since: daysAgo(AUDIT_DAYS) }),
        api.getAll('/admin/security-events/'),
        api.getAll('/admin/messages/'),
        api.getAll('/admin/reviews/'),
        api.get('/admin/settings/'),
      ])
      db().users = users
      db().restaurants = restaurants.map((r) => mapRestaurant(r))
      // Owners are not membership rows in the API; the console lists them alongside the team.
      db().memberships = [
        ...restaurants.map((r) => ({ id: `owner-${r.id}`, restaurant_id: r.id, user_id: r.owner_id, email: r.owner_email, role: 'owner', created_at: r.created_at })),
        ...memberships,
      ]
      db().orders = orders
      db().payments = payments
      db().refunds = refunds
      db().reservations = reservations
      db().audit = audit
      db().security = security
      db().messages = messages
      db().reviews = reviews
      db().settings = settings
      db().loaded = true
    } catch (err) {
      db().error = err.message
      throw err
    } finally {
      db().loading = false
      commit()
    }
  }

  const replace = (collection, row, map = (x) => x) => {
    db()[collection] = db()[collection].map((x) => (x.id === row.id ? map(row) : x))
    commit()
    return row
  }

  return {
    loadAdmin: loadAll,
    setRestaurantReview: async (rid, review_state, reason = '') => replace('restaurants', await api.patch(`/admin/restaurants/${rid}/`, { review_state, reason }), (r) => mapRestaurant(r)),
    /** Admin deactivation: hidden from guests, no new orders or bookings; only an admin can undo it. */
    setRestaurantActive: async (rid, is_active, reason = '') => replace('restaurants', await api.patch(`/admin/restaurants/${rid}/`, { is_active, reason }), (r) => mapRestaurant(r)),
    /** Permanent: the restaurant leaves the platform; its orders, payments and audit history stay. */
    deleteRestaurant: async (rid, reason = '') => {
      await api.delete(`/admin/restaurants/${rid}/`, { reason })
      db().restaurants = db().restaurants.filter((r) => r.id !== rid)
      db().memberships = db().memberships.filter((m) => m.restaurant_id !== rid)
      db().reviews = db().reviews.filter((r) => r.restaurant_id !== rid)
      commit()
    },
    /** Takes one person's access to one restaurant away (never the owner's). */
    removeMembership: async (id) => {
      await api.delete(`/admin/memberships/${id}/`)
      db().memberships = db().memberships.filter((m) => m.id !== id)
      commit()
    },
    setReviewHidden: async (id, hidden) => replace('reviews', await api.patch(`/admin/reviews/${id}/`, { hidden })),
    deleteReview: async (id) => {
      await api.delete(`/admin/reviews/${id}/`)
      db().reviews = db().reviews.filter((r) => r.id !== id)
      commit()
    },
    // A restaurant's full menu (hidden dishes included); loaded on demand, not cached.
    loadRestaurantMenu: (rid) => api.get(`/admin/restaurants/${rid}/menu/`),
    setMenuCategoryActive: (id, is_active) => api.patch(`/admin/menu-categories/${id}/`, { is_active }),
    setMenuItemAvailable: (id, is_available) => api.patch(`/admin/menu-items/${id}/`, { is_available }),
    deleteMenuCategory: (id) => api.delete(`/admin/menu-categories/${id}/`),
    deleteMenuItem: (id) => api.delete(`/admin/menu-items/${id}/`),
    setUserActive: async (uid, is_active) => replace('users', await api.patch(`/admin/users/${uid}/`, { is_active })),
    /** Permanent: the backend erases the account; its orders and audit history stay, anonymised. */
    deleteUser: async (uid) => {
      await api.delete(`/admin/users/${uid}/`)
      db().users = db().users.filter((u) => u.id !== uid)
      db().memberships = db().memberships.filter((m) => m.user_id !== uid)
      commit()
    },
    setUserAdmin: async (uid, is_platform_admin) => replace('users', await api.patch(`/admin/users/${uid}/`, { is_platform_admin })),
    resolveSecurityEvent: async (id, resolved, note = '') => replace('security', await api.patch(`/admin/security-events/${id}/`, { resolved, note })),
    // contact form messages — /admin/messages/
    setMessageStatus: async (id, status) => replace('messages', await api.patch(`/admin/messages/${id}/`, { status })),
    deleteMessage: async (id) => {
      await api.delete(`/admin/messages/${id}/`)
      db().messages = db().messages.filter((m) => m.id !== id)
      commit()
    },
    savePlatformSettings: async (changes) => {
      db().settings = await api.patch('/admin/settings/', changes)
      commit()
      return db().settings
    },
    loadHealth: async () => {
      db().health = await api.get('/admin/health/')
      commit()
      return db().health
    },
  }
}
