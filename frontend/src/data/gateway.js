/*
 * One door for screens, whichever mode is on (src/api/config.js):
 * - demo: reads come from the demo database, writes go to store actions;
 * - api:  reads and writes go to src/api/services, adapted to the same model.
 *
 * Screens call `useResource` to read and `useGateway()` to write; every write
 * returns a promise, so call it as `await attempt(() => gateway.x(...))`.
 * Features are added here as they are connected to the API.
 */
import { useMemo } from 'react'
import { API_MODE } from '../api/config'
import { useQuery } from '../utils/useAsync'
import { useData } from './store'
import * as restaurantsApi from '../api/services/restaurants'
import * as menuApi from '../api/services/menu'
import * as operationsApi from '../api/services/operations'
import * as insightsApi from '../api/services/insights'
import { ownerMembership } from '../api/adapters'
import { fullName, toISODate, today } from '../utils/format'
import {
  ACTIVE_ORDER_STATUSES,
  inventoryFor,
  itemSales,
  levelFrom,
  menuCategories,
  menuItems,
  methodBreakdown,
  movementsFor,
  notesWithGuest,
  ordersInRange,
  PAYMENT_METHODS,
  paymentsFor,
  paymentSummary,
  performance,
  salesTrend,
  statusBreakdown,
  stockLevel,
  userById,
} from './selectors'

const noop = () => {}

/**
 * Reads one resource. `readDemo(db)` derives it from the demo database (and
 * re-runs whenever demo data changes); `loadApi(signal)` fetches it. Returns
 * `{ data, loading, error, reload }` in both modes.
 */
export function useResource(readDemo, loadApi, deps) {
  const { db, version } = useData()
  // `deps` are primitives (ids, dates, filters), so their JSON is a stable key.
  const key = JSON.stringify(deps)
  const demo = useMemo(() => (API_MODE ? undefined : readDemo(db)), [db, version, key]) // eslint-disable-line react-hooks/exhaustive-deps
  const live = useQuery(API_MODE ? loadApi : null, deps)
  return API_MODE ? live : { data: demo, loading: false, error: null, reload: noop }
}

// -- shared reads ------------------------------------------------------------------------

const byTableNumber = (a, b) => a.table_number - b.table_number
const newestFirst = (a, b) => b.created_at.localeCompare(a.created_at)

/** GET /restaurants/:rid/tables/ */
export function useTables(rid) {
  return useResource(
    (db) => db.tables.filter((t) => t.restaurant_id === rid).sort(byTableNumber),
    (signal) => restaurantsApi.listTables(rid, { signal }).then((rows) => rows.sort(byTableNumber)),
    [rid],
  )
}

/**
 * GET /restaurants/:rid/reservations/ — filters: `date` (one day), `status`, `table`.
 * The API has no date range; pass `enabled: false` to skip loading.
 */
export function useReservations(rid, { date, status, table } = {}, { enabled = true } = {}) {
  return useResource(
    (db) =>
      enabled
        ? db.reservations.filter(
            (r) => r.restaurant_id === rid && (!date || r.reservation_date === date) && (!status || r.status === status) && (!table || r.table_id === table),
          )
        : [],
    enabled ? (signal) => operationsApi.listReservations(rid, { date, status, table }, { signal }) : null,
    [rid, date, status, table, enabled],
  )
}

/**
 * Reservations for several days at once, as `{ [date]: rows }`. The API
 * filters by one date per request, so the days load in parallel.
 */
export function useReservationDays(rid, days) {
  return useResource(
    (db) => Object.fromEntries(days.map((d) => [d, db.reservations.filter((r) => r.restaurant_id === rid && r.reservation_date === d)])),
    async (signal) => {
      const lists = await Promise.all(days.map((date) => operationsApi.listReservations(rid, { date }, { signal })))
      return Object.fromEntries(days.map((d, i) => [d, lists[i]]))
    },
    [rid, days.join()],
  )
}

/** GET /restaurants/:rid/orders/ — filters: `status` (one), `table`, `date_from`/`date_to` (YYYY-MM-DD). Newest first. */
export function useOrders(rid, { status, table, date_from, date_to } = {}, { enabled = true } = {}) {
  return useResource(
    (db) =>
      enabled
        ? db.orders
            .filter((o) => {
              const day = toISODate(new Date(o.created_at))
              return (
                o.restaurant_id === rid &&
                (!status || o.status === status) &&
                (!table || o.table_id === table) &&
                (!date_from || day >= date_from) &&
                (!date_to || day <= date_to)
              )
            })
            .sort(newestFirst)
        : [],
    enabled ? (signal) => operationsApi.listOrders(rid, { status, table, date_from, date_to }, { signal }) : null,
    [rid, status, table, date_from, date_to, enabled],
  )
}

const byPosition = (a, b) => a.position - b.position || a.name.localeCompare(b.name)

/**
 * The menu as `{ categories, items }`. Owners read the management API, which
 * includes hidden categories and unavailable dishes. Other roles get an empty
 * list from it, so they read the public menu: active categories and available
 * dishes only.
 */
export function useMenu(rid, { manage }) {
  return useResource(
    (db) => ({ categories: menuCategories(db, rid), items: menuItems(db, rid) }),
    async (signal) => {
      const menu = manage
        ? { categories: await menuApi.listCategories(rid, { signal }), items: await menuApi.listItems(rid, { signal }) }
        : await restaurantsApi.publicMenu(rid, { signal })
      return { categories: menu.categories.sort(byPosition), items: menu.items }
    },
    [rid, manage],
  )
}

/**
 * Units sold and revenue per dish between two dates (YYYY-MM-DD). API: the
 * revenue-by-menu-item report, owner and manager only.
 */
export function useItemSales(rid, start, end, { enabled = true } = {}) {
  return useResource(
    (db) => (enabled ? itemSales(ordersInRange(db, rid, start, end)) : []),
    enabled ? (signal) => insightsApi.revenueByMenuItem(rid, { start, end }, { signal }) : null,
    [rid, start, end, enabled],
  )
}

/** GET /restaurants/:rid/orders/:id/ — `data` is null when the order does not exist (or is hidden). */
export function useOrder(rid, id) {
  return useResource(
    (db) => db.orders.find((o) => o.id === id && o.restaurant_id === rid) ?? null,
    (signal) => operationsApi.getOrder(rid, id, { signal }).catch((err) => (err?.isNotFound ? null : Promise.reject(err))),
    [rid, id],
  )
}

/** Orders still in service (pending → served). The API filters one status at a time. */
export function useActiveOrders(rid) {
  return useResource(
    (db) => db.orders.filter((o) => o.restaurant_id === rid && ACTIVE_ORDER_STATUSES.includes(o.status)).sort(newestFirst),
    rid
      ? async (signal) => {
          const lists = await Promise.all(ACTIVE_ORDER_STATUSES.map((status) => operationsApi.listOrders(rid, { status }, { signal })))
          return lists.flat().sort(newestFirst)
        }
      : null,
    [rid],
  )
}

/** Number of orders with `status`, read from the paginated `count` (one row requested). */
export function useOrderCount(rid, status) {
  return useResource(
    (db) => db.orders.filter((o) => o.restaurant_id === rid && o.status === status).length,
    (signal) => operationsApi.ordersPage(rid, { status, page_size: 1 }, { signal }).then((page) => page.count),
    [rid, status],
  )
}

/** Payment summary of one order. API: owner and manager only. */
export function usePaymentSummary(rid, order, { enabled = true } = {}) {
  return useResource(
    (db) => (enabled && order ? paymentSummary(db, order) : null),
    enabled && order ? (signal) => operationsApi.paymentSummary(rid, order.id, { signal }) : null,
    [rid, order?.id, order?.updated_at, enabled],
  )
}

/** Payments recorded for one order, newest first. API: owner and manager only. */
export function usePayments(rid, orderId, { enabled = true } = {}) {
  return useResource(
    (db) => (enabled ? paymentsFor(db, orderId).sort(newestFirst) : []),
    enabled ? (signal) => operationsApi.listPayments(rid, orderId, { signal }) : null,
    [rid, orderId, enabled],
  )
}

/** Audit events about one record, newest first. API: owner and manager only. */
export function useRecordHistory(rid, resource_type, resource_id, { enabled = true } = {}) {
  return useResource(
    (db) => (enabled ? db.audit.filter((e) => e.restaurant_id === rid && e.resource_type === resource_type && e.resource_id === String(resource_id)) : []),
    enabled ? (signal) => insightsApi.auditEvents(rid, { resource_type, resource_id }, { signal }) : null,
    [rid, resource_type, resource_id, enabled],
  )
}

/**
 * Names for user IDs on records (recorded by, actor). The API has no user
 * lookup: names come from the members list (owners and managers may read
 * it; it carries emails only) and the signed-in user. Anyone else is shown
 * as "Member #id".
 */
export function usePeople(rid, { enabled = true } = {}) {
  const { db, user } = useData()
  const members = useResource(() => null, enabled ? (signal) => restaurantsApi.listMembers(rid, { signal }) : null, [rid, enabled])
  return useMemo(() => {
    if (!API_MODE) return (id) => fullName(userById(db, id))
    const known = new Map((members.data ?? []).map((m) => [m.user_id, m.email]))
    return (id) => {
      if (id === null || id === undefined) return '—'
      if (user && id === user.id) return fullName(user)
      return known.get(id) ?? `Member #${id}`
    }
  }, [db, members.data, user])
}

/**
 * The Payments page for a date range (`{ start, end, previous: { start, end } }`):
 * `{ perf, prev, methods, outstanding, transactions, transaction_count }`.
 * API: performance summary, payment-method and outstanding reports (owner and
 * manager). There is no restaurant-wide payments list, so `transactions` is
 * null in API mode.
 */
export function usePaymentsOverview(rid, range) {
  const label = (m) => PAYMENT_METHODS.find((x) => x.value === m.payment_method)?.label ?? m.payment_method
  return useResource(
    (db) => {
      const orders = ordersInRange(db, rid, range.start, range.end)
      const ids = new Set(orders.map((o) => o.id))
      const transactions = db.payments.filter((p) => ids.has(p.order_id)).sort(newestFirst)
      return {
        perf: performance(db, orders),
        prev: performance(db, ordersInRange(db, rid, range.previous.start, range.previous.end)),
        methods: methodBreakdown(db, orders),
        transactions,
        transaction_count: transactions.length,
        outstanding: orders
          .filter((o) => o.status !== 'cancelled')
          .map((o) => ({ ...o, ...paymentSummary(db, o) }))
          .filter((o) => o.payment_status !== 'paid')
          .sort(newestFirst),
      }
    },
    async (signal) => {
      const [perf, prev, methods, outstanding] = await Promise.all([
        insightsApi.performanceSummary(rid, range, { signal }),
        insightsApi.performanceSummary(rid, range.previous, { signal }),
        insightsApi.paymentMethods(rid, range, { signal }),
        insightsApi.outstandingPayments(rid, range, { signal }),
      ])
      return {
        perf,
        prev,
        methods: methods.map((m) => ({ ...m, label: label(m) })),
        transactions: null,
        transaction_count: perf.payment_transaction_count,
        outstanding,
      }
    },
    [rid, range.start, range.end, range.previous.start, range.previous.end],
  )
}

/**
 * Inventory items with their stock level. API: balances come from the list,
 * but without movements "low" cannot be worked out (see levelFrom); there is
 * no restaurant-wide movement feed either, so `movements` is null.
 */
export function useInventory(rid) {
  return useResource(
    (db) => ({ items: inventoryFor(db, rid), movements: db.movements.filter((m) => m.restaurant_id === rid) }),
    rid
      ? async (signal) => {
          const items = await operationsApi.listInventory(rid, {}, { signal })
          return { items: items.map((i) => ({ ...i, ...levelFrom(i.is_active, i.balance, null) })), movements: null }
        }
      : null,
    [rid],
  )
}

/** One inventory item with its movements (newest first) and full stock level; `item` is null when not found. */
export function useInventoryItem(rid, id) {
  return useResource(
    (db) => {
      const raw = db.inventory.find((i) => i.id === id && i.restaurant_id === rid)
      return raw ? { item: { ...raw, ...stockLevel(db, raw) }, movements: movementsFor(db, id) } : { item: null, movements: [] }
    },
    async (signal) => {
      try {
        const [item, movements] = await Promise.all([operationsApi.getInventoryItem(rid, id, { signal }), operationsApi.listMovements(rid, id, {}, { signal })])
        return { item: { ...item, ...levelFrom(item.is_active, item.balance, movements) }, movements }
      } catch (err) {
        if (err?.isNotFound) return { item: null, movements: [] }
        throw err
      }
    },
    [rid, id],
  )
}

// -- dashboard and navigation -------------------------------------------------------------------

/**
 * Pending and confirmed reservations from today on, soonest first. The API has
 * no date range, so it is one request per status, filtered here.
 */
export function useUpcomingReservations(rid) {
  const upcoming = (rows) =>
    rows
      .filter((r) => r.restaurant_id === rid && r.reservation_date >= today() && ['pending', 'confirmed'].includes(r.status))
      .sort((a, b) => `${a.reservation_date}${a.start_time}`.localeCompare(`${b.reservation_date}${b.start_time}`))
  return useResource(
    (db) => upcoming(db.reservations),
    rid
      ? async (signal) => {
          const lists = await Promise.all(['pending', 'confirmed'].map((status) => operationsApi.listReservations(rid, { status }, { signal })))
          return upcoming(lists.flat())
        }
      : null,
    [rid],
  )
}

/** The `count` newest orders (one page). */
export function useRecentOrders(rid, count) {
  return useResource(
    (db) => db.orders.filter((o) => o.restaurant_id === rid).sort(newestFirst).slice(0, count),
    (signal) => operationsApi.ordersPage(rid, { page_size: count }, { signal }).then((page) => page.results),
    [rid, count],
  )
}

/** The `count` newest audit events of the restaurant. API: owner and manager only. */
export function useRecentActivity(rid, count, { enabled = true } = {}) {
  return useResource(
    (db) => (enabled ? db.audit.filter((e) => e.restaurant_id === rid).slice(0, count) : []),
    enabled ? (signal) => insightsApi.recentAuditEvents(rid, count, { signal }) : null,
    [rid, count, enabled],
  )
}

/**
 * Audit events with optional `action`, `actor` (user id), `from` and `to`
 * (YYYY-MM-DD). API: filtered by the server; sign-in and password events are
 * global and never part of a restaurant's trail.
 */
export function useAuditEvents(rid, { action, actor, from, to }) {
  return useResource(
    (db) => {
      const memberIds = new Set(db.memberships.filter((m) => m.restaurant_id === rid).map((m) => m.user_id))
      return db.audit.filter(
        (e) =>
          (e.restaurant_id === rid || (e.restaurant_id === null && memberIds.has(e.actor_id))) &&
          (!action || e.action === action) &&
          (!actor || e.actor_id === Number(actor)) &&
          (!from || e.created_at.slice(0, 10) >= from) &&
          (!to || e.created_at.slice(0, 10) <= to),
      )
    },
    (signal) => insightsApi.auditEvents(rid, { action, actor, date_from: from, date_to: to }, { signal }),
    [rid, action, actor, from, to],
  )
}

// -- team ---------------------------------------------------------------------------------------

/**
 * Members with a `user` ({ email, first_name, last_name, … } as far as known).
 * API: the members list leaves out the owner and carries emails only; when
 * the signed-in user owns `restaurant`, an owner row is added for them.
 */
export function useTeam(restaurant, { includeOwner }) {
  const { user } = useData()
  const rid = restaurant.id
  return useResource(
    (db) => db.memberships.filter((m) => m.restaurant_id === rid).map((m) => ({ ...m, user: userById(db, m.user_id) })),
    async (signal) => {
      const members = (await restaurantsApi.listMembers(rid, { signal })).map((m) => ({ ...m, user: { id: m.user_id, email: m.email } }))
      return includeOwner ? [{ ...ownerMembership(restaurant, user), user }, ...members] : members
    },
    [rid, includeOwner, user?.id],
  )
}

/** A member's recent audit events (actor filter). API: owner and manager only; sign-in events are not exposed. */
export function useMemberActivity(rid, userId, { enabled = true } = {}) {
  return useResource(
    (db) => (enabled ? db.audit.filter((e) => e.actor_id === userId && (e.restaurant_id === rid || e.restaurant_id === null)).slice(0, 5) : []),
    enabled && userId ? (signal) => insightsApi.auditEvents(rid, { actor: userId }, { signal }).then((rows) => rows.slice(0, 5)) : null,
    [rid, userId, enabled],
  )
}

// -- reports and analytics (owner and manager) ------------------------------------------------

const methodLabel = (m) => ({ ...m, label: PAYMENT_METHODS.find((x) => x.value === m.payment_method)?.label ?? m.payment_method })

/**
 * Sales figures for a range (`{ start, end, previous }`): `{ perf, prev, trend,
 * items, methods, statuses, order_count }`. API: performance summary (both
 * periods), sales trends, revenue by menu item, payment methods and order
 * statuses. Payment methods count payments recorded in the range.
 */
export function useSalesReport(rid, range, grouping = 'day', { enabled = true } = {}) {
  return useResource(
    (db) => {
      const orders = ordersInRange(db, rid, range.start, range.end)
      return {
        perf: performance(db, orders),
        prev: performance(db, ordersInRange(db, rid, range.previous.start, range.previous.end)),
        trend: salesTrend(db, orders, range.start, range.end, grouping),
        items: itemSales(orders),
        methods: methodBreakdown(db, orders),
        statuses: statusBreakdown(orders),
        order_count: orders.length,
      }
    },
    enabled
      ? async (signal) => {
      const [perf, prev, trend, items, methods, statuses] = await Promise.all([
        insightsApi.performanceSummary(rid, range, { signal }),
        insightsApi.performanceSummary(rid, range.previous, { signal }),
        insightsApi.salesTrends(rid, range, grouping, { signal }),
        insightsApi.revenueByMenuItem(rid, range, { signal }),
        insightsApi.paymentMethods(rid, range, { signal }),
        insightsApi.orderStatuses(rid, range, { signal }),
      ])
      const cancelled = statuses.find((s) => s.status === 'cancelled')?.order_count ?? 0
      return {
        perf: { ...perf, cancelled_orders: cancelled },
        prev,
        trend,
        items,
        methods: methods.map(methodLabel),
        statuses,
        order_count: statuses.reduce((s, row) => s + row.order_count, 0),
      }
    }
      : null,
    [rid, range.start, range.end, range.previous.start, range.previous.end, grouping, enabled],
  )
}

/**
 * Reservations in the range and the previous one. The API has no reservation
 * report or date range, so the whole list is loaded once and filtered here.
 */
export function useReservationReport(rid, range, { enabled = true } = {}) {
  const pick = (rows, { start, end }) => rows.filter((x) => x.reservation_date >= start && x.reservation_date <= end)
  return useResource(
    (db) => {
      const rows = db.reservations.filter((x) => x.restaurant_id === rid)
      return { reservations: pick(rows, range), prevReservations: pick(rows, range.previous) }
    },
    enabled
      ? async (signal) => {
          const rows = await operationsApi.listReservations(rid, {}, { signal })
          return { reservations: pick(rows, range), prevReservations: pick(rows, range.previous) }
        }
      : null,
    [rid, range.start, range.end, range.previous.start, range.previous.end, enabled],
  )
}

/** Stock levels and the movements recorded in the range. API: one movements request per item. */
export function useInventoryReport(rid, range, { enabled = true } = {}) {
  const inRange = (m) => m.created_at.slice(0, 10) >= range.start && m.created_at.slice(0, 10) <= range.end
  return useResource(
    (db) => ({ inventory: inventoryFor(db, rid), movements: db.movements.filter((m) => m.restaurant_id === rid && inRange(m)) }),
    enabled
      ? async (signal) => {
          const items = await operationsApi.listInventory(rid, {}, { signal })
          const histories = await Promise.all(items.map((i) => operationsApi.listMovements(rid, i.id, {}, { signal })))
          return {
            inventory: items.map((i, n) => ({ ...i, ...levelFrom(i.is_active, i.balance, histories[n]) })),
            movements: histories.flat().filter(inRange),
          }
        }
      : null,
    [rid, range.start, range.end, enabled],
  )
}

/**
 * Analytics for a range: `{ perf, prev, trend, items, orders }`, where
 * `orders` are the non-cancelled orders placed in the range (for weekday and
 * hour patterns, which no report provides).
 */
export function useAnalytics(rid, range) {
  return useResource(
    (db) => {
      const orders = ordersInRange(db, rid, range.start, range.end).filter((o) => o.status !== 'cancelled')
      return {
        perf: performance(db, orders),
        prev: performance(db, ordersInRange(db, rid, range.previous.start, range.previous.end)),
        trend: salesTrend(db, orders, range.start, range.end),
        items: itemSales(orders),
        orders,
      }
    },
    async (signal) => {
      const [perf, prev, trend, items, orders] = await Promise.all([
        insightsApi.performanceSummary(rid, range, { signal }),
        insightsApi.performanceSummary(rid, range.previous, { signal }),
        insightsApi.salesTrends(rid, range, 'day', { signal }),
        insightsApi.revenueByMenuItem(rid, range, { signal }),
        operationsApi.listOrders(rid, { date_from: range.start, date_to: range.end }, { signal }),
      ])
      return { perf, prev, trend, items, orders: orders.filter((o) => o.status !== 'cancelled') }
    },
    [rid, range.start, range.end, range.previous.start, range.previous.end],
  )
}

/** Runs a demo store action as a promise, so both modes are awaited the same way. */
const demo = (fn) => Promise.resolve().then(fn)

export function useGateway() {
  const { actions, user } = useData()
  return useMemo(
    () => ({
      // -- restaurants --------------------------------------------------------------
      createRestaurant: (fields) => (API_MODE ? restaurantsApi.createRestaurant(user, fields) : demo(() => actions.createRestaurant(fields))),
      updateRestaurant: (rid, fields) => (API_MODE ? restaurantsApi.updateRestaurant(user, rid, fields) : demo(() => actions.updateRestaurant(rid, fields))),

      // -- members (owner) ----------------------------------------------------------------
      /** API: `{ user_id, role }` — the API has no lookup by email. Demo: `{ email, role }`. */
      addMember: (rid, values) => (API_MODE ? restaurantsApi.addMember(rid, values) : demo(() => actions.addMember(rid, values))),
      changeMemberRole: (rid, id, role) => (API_MODE ? restaurantsApi.changeMemberRole(rid, id, role) : demo(() => actions.changeMemberRole(id, role))),
      removeMember: (rid, id) => (API_MODE ? restaurantsApi.removeMember(rid, id) : demo(() => actions.removeMember(id))),

      // -- tables ---------------------------------------------------------------------
      createTable: (rid, fields) => (API_MODE ? restaurantsApi.createTable(rid, fields) : demo(() => actions.createTable(rid, fields))),
      updateTable: (rid, id, fields) => (API_MODE ? restaurantsApi.updateTable(rid, id, fields) : demo(() => actions.updateTable(id, fields))),
      deleteTable: (rid, id) => (API_MODE ? restaurantsApi.deleteTable(rid, id) : demo(() => actions.deleteTable(id))),

      // -- menu (owner) -----------------------------------------------------------------
      saveCategory: (rid, fields, id) =>
        API_MODE ? (id ? menuApi.updateCategory(rid, id, fields) : menuApi.createCategory(rid, fields)) : demo(() => actions.saveCategory(rid, fields, id)),
      deleteCategory: (id) => (API_MODE ? menuApi.deleteCategory(id) : demo(() => actions.deleteCategory(id))),
      saveItem: (fields, id) => (API_MODE ? (id ? menuApi.updateItem(id, fields) : menuApi.createItem(fields)) : demo(() => actions.saveItem(fields, id))),
      deleteItem: (id) => (API_MODE ? menuApi.deleteItem(id) : demo(() => actions.deleteItem(id))),

      // -- reservations -------------------------------------------------------------------------
      /**
       * API: guest name and phone go on the first line of the notes (see
       * notesWithGuest); the API has no fields for them. 409 on overlap.
       */
      createReservation: (rid, { guest_name, guest_phone, ...body }) =>
        API_MODE
          ? operationsApi.createReservation(rid, { ...body, notes: guest_name ? notesWithGuest(body.notes, guest_name, guest_phone) : body.notes })
          : demo(() => actions.createReservation(rid, { ...body, guest_name, guest_phone })),
      /** Status changes, table moves and cancelling (status=cancelled): owners and managers. */
      updateReservation: (rid, id, fields) => (API_MODE ? operationsApi.updateReservation(rid, id, fields) : demo(() => actions.updateReservation(id, fields))),

      // -- inventory (owner and manager) --------------------------------------------------------
      saveInventoryItem: (rid, fields, id) =>
        API_MODE
          ? id
            ? operationsApi.updateInventoryItem(rid, id, fields)
            : operationsApi.createInventoryItem(rid, fields)
          : demo(() => actions.saveInventoryItem(rid, fields, id)),
      /** Signed `quantity_delta`; the API refuses movements that would make the balance negative. */
      recordMovement: (rid, itemId, body) => (API_MODE ? operationsApi.recordMovement(rid, itemId, body) : demo(() => actions.recordMovement(itemId, body))),

      // -- orders and payments ----------------------------------------------------------------
      createOrder: (rid, body) => (API_MODE ? operationsApi.createOrder(rid, body) : demo(() => actions.createOrder(rid, body))),
      /** Forward steps for every member; cancelling for owners and managers, and never once paid. */
      transitionOrder: (rid, id, target) => (API_MODE ? operationsApi.transitionOrder(rid, id, target) : demo(() => actions.transitionOrder(id, target))),
      /** `idempotency_key`: one per payment attempt (newIdempotencyKey), so a retry never records twice. */
      recordPayment: (rid, orderId, values) =>
        API_MODE ? operationsApi.recordPayment(rid, orderId, values) : demo(() => actions.recordPayment(orderId, values)),
    }),
    [actions, user],
  )
}
