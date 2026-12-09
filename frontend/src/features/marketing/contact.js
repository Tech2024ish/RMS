/*
 * Contact & feedback: details, validation and delivery for the landing-page
 * "Contact us" section, the one place on the public site that shows the
 * support email.
 * ---------------------------------------------------------------------------
 * Messages are POSTed to the RMS API (/platform/contact/, read under
 * Admin › Messages). VITE_CONTACT_URL can point the form at another receiver,
 * such as a form-handling service. When delivery fails the form offers a
 * pre-filled email instead; it never reports a success that did not happen.
 * Kept free of React so the rules can be tested with `node --test`.
 */

const env = import.meta.env ?? {}
const read = (key, fallback = '') => String(env[key] ?? '').trim() || fallback

/** Shown in the info cards. Override per deployment; a card is hidden when its value is empty. */
export const CONTACT_DETAILS = {
  email: read('VITE_CONTACT_EMAIL', 'hello@rms.example'),
  phone: read('VITE_CONTACT_PHONE'),
  location: read('VITE_CONTACT_LOCATION', 'Kigali, Rwanda'),
}

export const CONTACT_ENDPOINT = read('VITE_CONTACT_URL', `${read('VITE_API_BASE_URL', '/api/v1').replace(/\/$/, '')}/platform/contact/`)
export const CONTACT_TOPICS = ['general', 'support', 'sales', 'suggestion', 'website_issue']
export const CONTACT_LIMITS = { name: 100, email: 254, phone: 32, subject: 150, message: 2000 }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_RE = /^\+?[\d\s()-]{7,}$/

export const emptyContact = { name: '', email: '', phone: '', topic: CONTACT_TOPICS[0], subject: '', message: '' }

/** Trims every field; the values that are validated, sent and mailed. */
export function normalizeContact(values = {}) {
  const text = (v) => String(v ?? '').trim()
  return {
    name: text(values.name),
    email: text(values.email),
    phone: text(values.phone),
    topic: values.topic,
    subject: text(values.subject),
    message: text(values.message),
  }
}

/** Returns `{ field: code }`; codes are translated by the form. Empty when valid. */
export function validateContact(values) {
  const v = normalizeContact(values)
  const errors = {}
  if (!v.name) errors.name = 'required'
  else if (v.name.length > CONTACT_LIMITS.name) errors.name = 'tooLong'
  if (!v.email) errors.email = 'required'
  else if (v.email.length > CONTACT_LIMITS.email || !EMAIL_RE.test(v.email)) errors.email = 'invalid'
  if (v.phone && (v.phone.length > CONTACT_LIMITS.phone || !PHONE_RE.test(v.phone))) errors.phone = 'invalid'
  if (!CONTACT_TOPICS.includes(v.topic)) errors.topic = 'invalid'
  if (v.subject.length > CONTACT_LIMITS.subject) errors.subject = 'tooLong'
  if (!v.message) errors.message = 'required'
  else if (v.message.length > CONTACT_LIMITS.message) errors.message = 'tooLong'
  return errors
}

export class ContactError extends Error {
  /** @param {'unavailable' | 'network' | 'rejected' | 'server'} reason */
  constructor(reason, status = 0) {
    super(`Message could not be sent (${reason}).`)
    this.reason = reason
    this.status = status
  }
}

/** POSTs one message as JSON. Resolves only when the receiver accepted it (2xx). */
export async function sendContact(payload, { endpoint = CONTACT_ENDPOINT, fetchImpl = globalThis.fetch } = {}) {
  if (!endpoint) throw new ContactError('unavailable')
  let response
  try {
    response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    })
  } catch {
    throw new ContactError('network')
  }
  if (!response.ok) throw new ContactError(response.status >= 500 ? 'server' : 'rejected', response.status)
}

/** A mailto: link carrying the draft, for when online delivery is not possible. */
export function contactMailto(values, fallbackSubject = 'Website contact', to = CONTACT_DETAILS.email) {
  const v = normalizeContact(values)
  const from = [v.name, v.email && `<${v.email}>`, v.phone && `· ${v.phone}`].filter(Boolean).join(' ')
  const body = `[${v.topic}]${from ? `\nFrom: ${from}` : ''}\n\n${v.message}`
  return `mailto:${to}?subject=${encodeURIComponent(v.subject || fallbackSubject)}&body=${encodeURIComponent(body)}`
}

export const initialContactState = { status: 'idle', errors: {}, reason: null }

/**
 * Submission state machine: idle → submitting → success | error, or invalid
 * when validation fails. A submit while one is in flight is ignored, so a
 * double click or repeated Enter cannot send the same message twice.
 */
export function createContactController({ send = sendContact, onChange } = {}) {
  let state = initialContactState
  const set = (next) => {
    state = next
    onChange?.(state)
  }
  return {
    get state() {
      return state
    },
    /** `deliver` overrides `send` for this submit, e.g. to use the current store actions. */
    async submit(values, deliver = send) {
      if (state.status === 'submitting') return false
      const errors = validateContact(values)
      if (Object.keys(errors).length) {
        set({ status: 'invalid', errors, reason: null })
        return false
      }
      set({ status: 'submitting', errors: {}, reason: null })
      try {
        await deliver({ ...normalizeContact(values), language: values.language })
        set({ status: 'success', errors: {}, reason: null })
        return true
      } catch (error) {
        set({ status: 'error', errors: {}, reason: error instanceof ContactError ? error.reason : 'network' })
        return false
      }
    },
    /** Called when the person edits after a result: clears it, keeps validation live. */
    edited(values) {
      if (state.status === 'submitting') return
      if (state.status === 'invalid') set({ status: 'invalid', errors: validateContact(values), reason: null })
      else if (state.status !== 'idle') set(initialContactState)
    },
  }
}
