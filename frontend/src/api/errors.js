/*
 * Turns DRF error responses into the `{ field: 'message' }` shape screens
 * already handle (ValidationError). DRF sends either `{"detail": "..."}` or
 * `{"field": ["msg", ...], "non_field_errors": [...]}`, and nested lists for
 * nested serializers such as an order's `items`.
 */
import { ValidationError } from '../data/errors'

const FALLBACK = {
  0: 'Cannot reach the RMS server. Check your connection and try again.',
  400: 'The request was not accepted. Check the details and try again.',
  401: 'Your session has ended. Please sign in again.',
  403: 'Your role does not allow this action. Ask a manager or the restaurant owner.',
  // The API answers 404 both for missing records and for records your role may not see.
  404: 'This record does not exist, or your role cannot access it.',
  409: 'This conflicts with an existing record.',
  500: 'The server had a problem. Please try again in a moment.',
}

export class ApiError extends ValidationError {
  constructor(fields, { status, code = null } = {}) {
    super(fields)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }

  get isNetwork() {
    return this.status === 0
  }
  get isUnauthorized() {
    return this.status === 401
  }
  /** Not found, or hidden because the signed-in role may not see it. */
  get isNotFound() {
    return this.status === 404
  }
  get isConflict() {
    return this.status === 409
  }
  get isValidation() {
    return this.status === 400
  }
  /** Worth offering "Try again": the request may succeed unchanged. */
  get isRetryable() {
    return this.status === 0 || this.status >= 500
  }
}

/** First readable message in a DRF error value (string, list or nested object). */
function message(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    for (const [index, entry] of value.entries()) {
      const text = message(entry)
      // A nested list error (e.g. items[1].quantity) names the row it belongs to.
      if (text) return entry && typeof entry === 'object' && !Array.isArray(entry) ? `Item ${index + 1}: ${text}` : text
    }
    return ''
  }
  if (typeof value === 'object') {
    for (const entry of Object.values(value)) {
      const text = message(entry)
      if (text) return text
    }
    // `{}` marks a valid row in a nested list error.
    return ''
  }
  return String(value)
}

/** Maps a parsed DRF error body to ValidationError fields. */
export function errorFields(body, status) {
  const fallback = FALLBACK[status] ?? (status >= 500 ? FALLBACK[500] : FALLBACK[400])
  if (!body || typeof body !== 'object') return { detail: fallback }
  if (Array.isArray(body)) return { detail: message(body) || fallback }
  // `detail` responses (NotFound, PermissionDenied, simplejwt, 409 conflicts) carry no field errors.
  if ('detail' in body) {
    const detail = message(body.detail)
    // An expired token says "Given token not valid…"; a failed login's 401 message is kept.
    const replace = status === 404 || (status === 401 && body.code === 'token_not_valid')
    return { detail: replace || !detail ? fallback : detail }
  }
  const fields = {}
  for (const [key, value] of Object.entries(body)) {
    const text = message(value)
    if (!text) continue
    if (key === 'non_field_errors') fields.detail = text
    else fields[key] = text
  }
  return Object.keys(fields).length ? fields : { detail: fallback }
}

export function apiError(status, body) {
  const code = body && typeof body === 'object' && !Array.isArray(body) && typeof body.code === 'string' ? body.code : null
  return new ApiError(errorFields(body, status), { status, code })
}

export const networkError = () => new ApiError({ detail: FALLBACK[0] }, { status: 0 })
