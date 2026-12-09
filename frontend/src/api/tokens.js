/*
 * JWT pair storage. "Keep me signed in" keeps the pair in localStorage;
 * otherwise it lives in sessionStorage and ends with the browser session.
 * Values are read from storage on every call, so a pair rotated by another
 * tab is picked up immediately.
 */
const KEY = 'ros.tokens'

function storage(kind) {
  try {
    return kind === 'session' ? window.sessionStorage : window.localStorage
  } catch {
    return null
  }
}

function load(kind) {
  try {
    const raw = storage(kind)?.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function current() {
  return load('session') ?? load('local')
}

export const tokens = {
  access: () => current()?.access ?? null,
  refresh: () => current()?.refresh ?? null,
  has: () => Boolean(current()?.refresh),

  /** Stores a pair. Without `remember`, the pair stays wherever the previous one was. */
  set({ access, refresh }, { remember } = {}) {
    const kind = remember === undefined ? (load('session') ? 'session' : 'local') : remember ? 'local' : 'session'
    tokens.clear()
    try {
      storage(kind)?.setItem(KEY, JSON.stringify({ access, refresh }))
    } catch {
      /* storage blocked: the session ends with the page */
    }
  },

  clear() {
    for (const kind of ['local', 'session']) {
      try {
        storage(kind)?.removeItem(KEY)
      } catch {
        /* ignore */
      }
    }
  },
}
