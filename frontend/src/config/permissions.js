/*
 * Restaurant role permissions, mirrored from the backend's single source of
 * truth: backend/domain/restaurants/permissions.py (RestaurantRolePolicy),
 * plus the menu ownership boundary (backend/domain/menu/permissions.py) and
 * docs/api/README.md.
 *
 * This map only decides what the interface shows. The backend still checks
 * every request; a 403/404 from the API always wins over this table.
 * When the backend policy changes, change it here and nowhere else.
 */
const ALL = ['owner', 'manager', 'staff']
const LEADERS = ['owner', 'manager']
const OWNER = ['owner']

export const PERMISSIONS = {
  // Restaurant record: the restaurants API is scoped to the owner.
  viewRestaurant: OWNER,
  editRestaurant: OWNER,

  // Menu management is owner-only in the API; everyone can read the menu.
  viewMenu: ALL,
  manageMenu: OWNER,

  // Membership: owners manage, managers may list, staff have no access.
  viewMembers: LEADERS,
  manageMembers: OWNER,

  // Tables: everyone views; owners and managers create, edit, delete and change status.
  viewTables: ALL,
  manageTables: LEADERS,

  // Reservations: everyone views and creates; owners and managers confirm, update and cancel.
  viewReservations: ALL,
  createReservations: ALL,
  manageReservations: LEADERS,

  // Orders: everyone views, creates and moves orders through valid statuses;
  // owners and managers edit notes and cancel.
  viewOrders: ALL,
  createOrders: ALL,
  operateOrders: ALL,
  manageOrders: LEADERS,

  // Payments: any restaurant member records payments; records are immutable.
  // Listing payments and reading an order's payment summary is leadership only
  // (backend/domain/payments/views.py uses access="manage" for both GETs).
  viewPayments: LEADERS,
  recordPayments: ALL,

  // Inventory: everyone reads; owners and managers create items and record movements.
  viewInventory: ALL,
  manageInventory: LEADERS,

  // Reports, analytics, CSV export and audit history: restaurant leadership only.
  viewReports: LEADERS,
  viewAudit: LEADERS,
}

/** True when `role` may perform `permission`. Unknown permissions are denied. */
export function allows(role, permission) {
  return Boolean(role && PERMISSIONS[permission]?.includes(role))
}
