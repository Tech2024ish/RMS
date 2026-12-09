/* Identity — backend/domain/identity/urls.py */
import { toUser } from '../adapters'
import { api } from '../client'
import { tokens } from '../tokens'

export async function me(options) {
  return toUser(await api.get('/auth/me/', options))
}

/** POST /auth/token/ (email, password) → {access, refresh}, then the profile. */
export async function signIn({ email, password, remember = true }) {
  const pair = await api.post('/auth/token/', { email: String(email).trim(), password }, { auth: false })
  tokens.set(pair, { remember })
  try {
    return await me()
  } catch (err) {
    tokens.clear()
    throw err
  }
}

/** POST /auth/register/ returns the user, not tokens, so sign in afterwards. */
export async function register({ email, password, first_name = '', last_name = '', remember = true }) {
  await api.post('/auth/register/', { email: String(email).trim(), password, first_name, last_name }, { auth: false })
  return signIn({ email, password, remember })
}

/** POST /auth/logout/ blacklists the refresh token. Local tokens are cleared either way. */
export function signOut() {
  const refresh = tokens.refresh()
  const request = refresh ? api.post('/auth/logout/', { refresh }, { refresh: false }).catch(() => null) : Promise.resolve(null)
  tokens.clear()
  return request
}

/** POST /auth/change-password/ → 204. The API revokes every refresh token, so the session ends. */
export async function changePassword({ current_password, new_password }) {
  await api.post('/auth/change-password/', { current_password, new_password })
  tokens.clear()
}

/** Always answers the same way, whether or not the email exists. */
export const requestPasswordReset = (email) => api.post('/auth/password-reset/request/', { email: String(email).trim() }, { auth: false })

/** The emailed instructions carry a `uid` and a `token`; both are required. */
export const confirmPasswordReset = ({ uid, token, new_password }) =>
  api.post('/auth/password-reset/confirm/', { uid, token, new_password }, { auth: false })
