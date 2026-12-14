/*
 * The one HTTP client for the Django REST API.
 * ---------------------------------------------------------------------------
 * Contract (backend/domain/identity): POST /auth/token/ returns {access, refresh}
 * in the JSON body (no cookies). Refresh tokens rotate and the old one is
 * blacklisted, so concurrent refreshes would revoke each other: every refresh
 * goes through one shared promise.
 *
 * Storage: the access token lives only in memory. The refresh token is kept in
 * sessionStorage (tab lifetime) or, when the user ticks "keep me signed in",
 * localStorage, so a page reload can restore the session. The backend issues
 * the refresh token in the response body, so it cannot be kept in an HttpOnly
 * cookie without a backend change; it is short-lived (1 day), rotated on every
 * use and blacklisted on logout.
 */

import { currentLanguage, translate } from '../i18n/runtime.js'

export const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || globalThis.RMS_API_BASE_URL || '/api/v1').replace(/\/$/, '')

const REFRESH_KEY = 'rms.refresh'

let accessToken = null
let refreshPromise = null
const expiredListeners = new Set()
const maintenanceListeners = new Set()

export class ApiError extends Error {
  /**
   * @param {number} status HTTP status (0 when the server could not be reached)
   * @param {Record<string, string>} fields first message per field, plus `detail`
   */
  constructor(status, fields, body) {
    super(fields.detail ?? Object.values(fields)[0] ?? translate('ui.errors.failed'))
    this.status = status
    this.fields = fields
    this.body = body
  }
}

/** Flattens DRF error bodies ({field: [msg]}, {detail}, [msg]) into {field: msg}. */
export function normalizeErrors(status, body) {
  const first = (v) => (Array.isArray(v) ? first(v[0]) : v && typeof v === 'object' ? first(Object.values(v)[0]) : v)
  if (Array.isArray(body)) return { detail: String(first(body)) }
  if (body && typeof body === 'object') {
    const fields = {}
    for (const [key, value] of Object.entries(body)) {
      if (key === 'code' || key === 'messages') continue
      fields[key === 'non_field_errors' ? 'detail' : key] = String(first(value))
    }
    if (Object.keys(fields).length) return fields
  }
  const known = [0, 401, 403, 404, 405, 409]
  const key = known.includes(status) ? `http${status}` : status >= 500 ? 'server' : 'failed'
  return { detail: translate(`ui.errors.${key}`) }
}

// -- token storage --------------------------------------------------------------

function storedRefresh() {
  try {
    return sessionStorage.getItem(REFRESH_KEY) ?? localStorage.getItem(REFRESH_KEY)
  } catch {
    return null
  }
}

function storeRefresh(token, remember) {
  try {
    const persistent = remember ?? localStorage.getItem(REFRESH_KEY) !== null
    sessionStorage.removeItem(REFRESH_KEY)
    localStorage.removeItem(REFRESH_KEY)
    if (token) (persistent ? localStorage : sessionStorage).setItem(REFRESH_KEY, token)
  } catch {
    /* storage blocked: the session lasts until reload */
  }
}

export const hasStoredSession = () => Boolean(storedRefresh())

export function setTokens({ access, refresh }, remember) {
  accessToken = access ?? null
  if (refresh !== undefined) storeRefresh(refresh, remember)
}

export function clearTokens() {
  accessToken = null
  storeRefresh(null)
}

/** Called with the message when the platform answers 503 for maintenance. */
export function onMaintenance(listener) {
  maintenanceListeners.add(listener)
  return () => maintenanceListeners.delete(listener)
}

/** Called when a refresh fails: the UI signs the user out. */
export function onSessionExpired(listener) {
  expiredListeners.add(listener)
  return () => expiredListeners.delete(listener)
}

/** Single-flight refresh: concurrent 401s share one /auth/token/refresh/ call. */
export function refreshAccessToken() {
  if (!refreshPromise) {
    const refresh = storedRefresh()
    refreshPromise = (async () => {
      if (!refresh) throw new ApiError(401, normalizeErrors(401))
      const res = await send('POST', '/auth/token/refresh/', { body: { refresh }, auth: false })
      setTokens(res)
      return res.access
    })()
      .catch((err) => {
        clearTokens()
        expiredListeners.forEach((fn) => fn(err))
        throw err
      })
      .finally(() => {
        refreshPromise = null
      })
  }
  return refreshPromise
}

// -- requests -------------------------------------------------------------------

function buildUrl(path, query) {
  const url = `${API_BASE_URL}${path}`
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') params.set(k, v)
  const qs = params.toString()
  return qs ? `${url}?${qs}` : url
}

async function send(method, path, { body, query, auth = true } = {}) {
  // The interface language, so server messages can follow it where the backend translates them.
  const headers = { Accept: 'application/json', 'Accept-Language': currentLanguage() }
  // FormData (file uploads) sets its own multipart Content-Type with the boundary.
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`
  let res
  try {
    res = await fetch(buildUrl(path, query), { method, headers, body: body === undefined || isForm ? body : JSON.stringify(body) })
  } catch {
    throw new ApiError(0, normalizeErrors(0))
  }
  const text = await res.text()
  let data = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }
  if (res.status === 503 && data?.maintenance) maintenanceListeners.forEach((fn) => fn(data.detail))
  if (!res.ok) throw new ApiError(res.status, normalizeErrors(res.status, data), data)
  return data
}

/** Downloads a file (e.g. a CSV export) with the signed-in user's token and saves it. */
export async function downloadFile(path, query, fallbackName = 'export.csv') {
  if (!accessToken && storedRefresh()) await refreshAccessToken()
  const get = () => fetch(buildUrl(path, query), { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} })
  let res = await get().catch(() => null)
  if (res?.status === 401) {
    await refreshAccessToken()
    res = await get().catch(() => null)
  }
  if (!res) throw new ApiError(0, normalizeErrors(0))
  if (!res.ok) {
    const text = await res.text()
    let data
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
    throw new ApiError(res.status, normalizeErrors(res.status, data), data)
  }
  const name = /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallbackName
  const url = URL.createObjectURL(await res.blob())
  const link = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return name
}

/**
 * Loads a private image (e.g. an inventory photo, served only to the restaurant's team)
 * with the signed-in user's token, as an object URL for <img>. Revoke it when done.
 */
export async function fetchImageUrl(path) {
  if (!accessToken && storedRefresh()) await refreshAccessToken()
  const url = path.startsWith('/api/v1/') ? `${API_BASE_URL}${path.slice('/api/v1'.length)}` : buildUrl(path)
  const get = () => fetch(url, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} })
  let res = await get().catch(() => null)
  if (res?.status === 401) {
    await refreshAccessToken()
    res = await get().catch(() => null)
  }
  if (!res?.ok) throw new ApiError(res?.status ?? 0, normalizeErrors(res?.status ?? 0))
  return URL.createObjectURL(await res.blob())
}

/** Authenticated request; on 401 refreshes the access token once and retries. */
export async function request(method, path, options = {}) {
  const auth = options.auth ?? true
  if (auth && !accessToken && storedRefresh()) await refreshAccessToken()
  try {
    return await send(method, path, options)
  } catch (err) {
    if (!(auth && err instanceof ApiError && err.status === 401)) throw err
    await refreshAccessToken()
    return send(method, path, options)
  }
}

/** Reads every page of a paginated list (DRF page-number pagination). */
export async function getAll(path, query = {}) {
  const rows = []
  for (let page = 1; page < 200; page++) {
    const data = await request('GET', path, { query: { ...query, page, page_size: 100 } })
    if (Array.isArray(data)) return data
    rows.push(...data.results)
    if (!data.next) break
  }
  return rows
}

export const api = {
  get: (path, query) => request('GET', path, { query }),
  post: (path, body) => request('POST', path, { body: body ?? {} }),
  patch: (path, body) => request('PATCH', path, { body }),
  put: (path, body) => request('PUT', path, { body }),
  /** POST a FormData body as multipart/form-data (file uploads). */
  upload: (path, formData) => request('POST', path, { body: formData }),
  /** body is optional (e.g. a reason recorded in the audit log). */
  delete: (path, body) => request('DELETE', path, body ? { body } : {}),
  getAll,
}

/** API paths the backend returns for files it serves (e.g. uploaded cover photos) → full URLs. */
export function mediaUrl(url) {
  if (!url) return ''
  return url.startsWith('/api/v1/') ? `${API_BASE_URL}${url.slice('/api/v1'.length)}` : url
}

/** True for an uploaded cover photo served by the API, as opposed to a pasted web link. */
export const isUploadedCover = (url) => /\/public\/restaurants\/\d+\/cover\//.test(url ?? '')
