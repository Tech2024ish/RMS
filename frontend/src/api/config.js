/*
 * Runtime configuration, read from Vite environment variables (see
 * frontend/.env.example). Nothing here is a production URL.
 *
 * VITE_DATA_MODE      `demo` (default) keeps the in-browser demo database;
 *                     `api` signs in against the Django API.
 * VITE_API_BASE_URL   Base of the versioned API. Defaults to the same-origin
 *                     `/api/v1`, which the Vite dev server proxies to Django.
 */
const env = import.meta.env ?? {}

export const DATA_MODE = env.VITE_DATA_MODE === 'api' ? 'api' : 'demo'
export const API_MODE = DATA_MODE === 'api'
export const API_BASE_URL = (env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '')
