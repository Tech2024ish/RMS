/*
 * Loads Google Identity Services (the official "Sign in with Google" library) once,
 * on the first page that needs it. Pages without a Google button never download it.
 * https://developers.google.com/identity/gsi/web
 */
const SCRIPT_URL = 'https://accounts.google.com/gsi/client'
let loading = null

/** Resolves to window.google.accounts.id, or rejects if the script cannot load (offline, blocked). */
export function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = SCRIPT_URL
      script.async = true
      script.defer = true
      script.onload = () => (window.google?.accounts?.id ? resolve(window.google.accounts.id) : reject(new Error('Google Identity Services unavailable')))
      script.onerror = () => {
        loading = null // allow a retry on the next page
        script.remove()
        reject(new Error('Google Identity Services failed to load'))
      }
      document.head.appendChild(script)
    })
  }
  return loading
}

// The client ID the library was initialised with, and the handler for the current page.
let initialisedFor = null
let handler = null

/** Points Google's credential callback at `onCredential` (one handler at a time, for the visible button). */
export function setCredentialHandler(gis, clientId, onCredential) {
  handler = onCredential
  if (initialisedFor !== clientId) {
    gis.initialize({
      client_id: clientId,
      callback: (response) => handler?.(response.credential),
      ux_mode: 'popup',
      use_fedcm_for_button: true,
    })
    initialisedFor = clientId
  }
}
