/*
 * Reports, analytics, CSV exports and the audit trail — owner and manager only
 * (staff receive 404). Every report needs start_date and end_date (YYYY-MM-DD).
 */
import { toAuditEvent, toPaymentCollection, toReportRow } from '../adapters'
import { api, download } from '../client'
import { fetchAll, toPage } from '../pagination'

const base = (rid) => `/restaurants/${rid}`
const range = ({ start, end }) => ({ start_date: start, end_date: end })

export const financialSummary = async (rid, dates, options) => toReportRow(await api.get(`${base(rid)}/reports/financial-summary/`, { ...options, query: range(dates) }))

/** Payment events recorded within the range (not the orders created in it). */
export const paymentMethods = async (rid, dates, options) =>
  (await api.get(`${base(rid)}/reports/payment-methods/`, { ...options, query: range(dates) })).map(toReportRow)

export const orderStatuses = async (rid, dates, options) =>
  (await api.get(`${base(rid)}/reports/order-statuses/`, { ...options, query: range(dates) })).map(toReportRow)

export const outstandingPayments = (rid, dates, options) =>
  fetchAll(`${base(rid)}/reports/outstanding-payments/`, { ...options, query: range(dates), adapt: toReportRow })

/** `grouping` is day, week or month (the CSV export calls it `group_by`). */
export const salesTrends = async (rid, dates, grouping, options) =>
  (await api.get(`${base(rid)}/analytics/sales-trends/`, { ...options, query: { ...range(dates), grouping } })).map(toReportRow)

export const topSellingItems = async (rid, dates, limit = 10, options) =>
  (await api.get(`${base(rid)}/analytics/top-selling-items/`, { ...options, query: { ...range(dates), limit } })).map(toReportRow)

export const revenueByMenuItem = (rid, dates, options) =>
  fetchAll(`${base(rid)}/analytics/revenue-by-menu-item/`, { ...options, query: range(dates), adapt: toReportRow })

export const paymentCollection = async (rid, dates, options) =>
  toPaymentCollection(await api.get(`${base(rid)}/analytics/payment-collection/`, { ...options, query: range(dates) }))

export const performanceSummary = async (rid, dates, options) =>
  toReportRow(await api.get(`${base(rid)}/analytics/performance-summary/`, { ...options, query: range(dates) }))

/** Server-side CSV exports and their query parameters. */
const EXPORTS = {
  'financial-summary': 'reports/financial-summary',
  'payment-methods': 'reports/payment-methods',
  'order-statuses': 'reports/order-statuses',
  'outstanding-payments': 'reports/outstanding-payments',
  'sales-trends': 'analytics/sales-trends',
  'top-selling-items': 'analytics/top-selling-items',
  'revenue-by-menu-item': 'analytics/revenue-by-menu-item',
  'payment-collection': 'analytics/payment-collection',
  'performance-summary': 'analytics/performance-summary',
}

/** Downloads a CSV export. `extra` carries `group_by` (sales trends) or `limit` (top sellers). */
export function exportCsv(rid, report, dates, extra = {}) {
  return download(`${base(rid)}/${EXPORTS[report]}/export/`, { query: { ...range(dates), ...extra }, filename: `${report}-${dates.start}-to-${dates.end}.csv` })
}

/** Filters: action, resource_type, resource_id, actor (user id), date_from, date_to. */
export const auditEvents = (rid, query, options) => fetchAll(`${base(rid)}/audit-events/`, { ...options, query, adapt: (e) => toAuditEvent(e, rid) })

/** The `count` newest audit events (one page). */
export const recentAuditEvents = async (rid, count, options) =>
  toPage(await api.get(`${base(rid)}/audit-events/`, { ...options, query: { page_size: count } }), (e) => toAuditEvent(e, rid)).results
