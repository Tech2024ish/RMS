/*
 * The one HTTP client for the Django API.
 *
 * - JSON in and out; 204 and empty bodies resolve to null.
 * - Attaches `Authorization: Bearer <access>` unless `auth: false`.
 * - On 401 it refreshes the pair once and retries. Refresh tokens rotate and
 *   the old one is blacklisted, so concurrent refreshes would log the user
 *   out: one refresh runs at a time and every waiting request shares it.
 * - Errors are ApiError (a ValidationError), so `attempt()` handles them.
 */
import { API_BASE_URL } from './config'
import { apiError, networkError } from './errors'
import { tokens } from './tokens'

let onAuthLost = () => {}

/** Called once the session can no longer be refreshed (the store signs the user out). */
export function setAuthLostHandler(handler) {
  onAuthLost = handler
}

export function buildUrl(path, query) {
  const url = /^https?:\/\//.test(path) ? path : `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`
  if (!query) return url
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    params.append(key, String(value))
  }
  const search = params.toString()
  return search ? `${url}${url.includes('?') ? '&' : '?'}${search}` : url
}

async function parse(response) {
  if (response.status === 204) return null
  const text = await response.text()
  if (!text) return null
  if ((response.headers.get('Content-Type') ?? '').includes('json')) {
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }
  return text
}

let refreshing = null

async function rotate() {
  const refresh = tokens.refresh()
  if (!refresh) return false
  let response
  try {
    response = await fetch(buildUrl('/auth/token/refresh/'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ refresh }),
    })
  } catch {
    throw networkError()
  }
  if (!response.ok) {
    // Another tab may have rotated the pair while this request was in flight.
    if (tokens.refresh() && tokens.refresh() !== refresh) return true
    tokens.clear()
    return false
  }
  const pair = await parse(response)
  tokens.set({ access: pair.access, refresh: pair.refresh ?? refresh })
  return true
}

/** Refreshes the pair unless someone already did since `staleAccess` was sent. */
function refreshTokens(staleAccess) {
  const access = tokens.access()
  if (access && access !== staleAccess) return Promise.resolve(true)
  refreshing ??= rotate().finally(() => {
    refreshing = null
  })
  return refreshing
}

async function send(method, path, options = {}, retried = false) {
  const { body, query, auth = true, signal, headers: extra, raw = false, refresh = true } = options
  const headers = { Accept: 'application/json', ...extra }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  // Read synchronously so a caller may clear tokens right after starting a request (logout).
  const access = auth ? tokens.access() : null
  if (access) headers.Authorization = `Bearer ${access}`

  let response
  try {
    response = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  } catch (err) {
    if (err?.name === 'AbortError') throw err
    throw networkError()
  }

  if (response.status === 401 && access && refresh && !retried) {
    if (await refreshTokens(access)) return send(method, path, options, true)
    onAuthLost()
  }
  if (!response.ok) throw apiError(response.status, await parse(response))
  return raw ? response : parse(response)
}

export const api = {
  get: (path, options) => send('GET', path, options),
  post: (path, body, options) => send('POST', path, { ...options, body }),
  put: (path, body, options) => send('PUT', path, { ...options, body }),
  patch: (path, body, options) => send('PATCH', path, { ...options, body }),
  delete: (path, options) => send('DELETE', path, options),
}

function filenameFrom(disposition) {
  if (!disposition) return null
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
  if (encoded) return decodeURIComponent(encoded[1])
  return /filename="?([^";]+)"?/i.exec(disposition)?.[1] ?? null
}

/**
 * Authenticated file download (CSV exports). A plain link cannot send the
 * Authorization header, so the file is fetched and saved from a blob.
 */
export async function download(path, { query, filename, signal } = {}) {
  const response = await send('GET', path, { query, signal, raw: true, headers: { Accept: 'text/csv, */*' } })
  const blob = await response.blob()
  const name = filenameFrom(response.headers.get('Content-Disposition')) ?? filename ?? 'download.csv'
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
  return name
}
