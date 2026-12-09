/*
 * DRF page-number pagination: `{count, next, previous, results}`. Some
 * endpoints (members, tables, public menu) return a plain array instead.
 * Both become `{results, count, hasNext, hasPrevious}`.
 */
import { api } from './client'

export function toPage(data, adapt = (row) => row) {
  if (Array.isArray(data)) return { results: data.map(adapt), count: data.length, hasNext: false, hasPrevious: false }
  return {
    results: (data?.results ?? []).map(adapt),
    count: data?.count ?? 0,
    hasNext: Boolean(data?.next),
    hasPrevious: Boolean(data?.previous),
  }
}

/** Largest page the API serves (common/pagination.py max_page_size). */
export const MAX_PAGE_SIZE = 100

/**
 * Every row of a paginated list. Pages are requested by number rather than by
 * following `next`, whose absolute URL points past the dev proxy.
 */
export async function fetchAll(path, { query, adapt, signal, maxPages = 50 } = {}) {
  const rows = []
  for (let page = 1; page <= maxPages; page++) {
    const data = await api.get(path, { query: { ...query, page, page_size: MAX_PAGE_SIZE }, signal })
    const result = toPage(data, adapt)
    rows.push(...result.results)
    if (!result.hasNext) break
  }
  return rows
}
