import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Loads data for a screen. `load(signal)` returns a promise; it re-runs when
 * `deps` change or `reload()` is called, and earlier runs are aborted.
 * Previous data stays on screen while reloading, so lists do not flash.
 * Pass `load = null` to skip loading entirely.
 */
export function useQuery(load, deps) {
  const [state, setState] = useState({ data: undefined, error: null, loading: Boolean(load) })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!load) return undefined
    const controller = new AbortController()
    Promise.resolve()
      .then(() => {
        setState((s) => (s.loading && !s.error ? s : { ...s, loading: true, error: null }))
        return load(controller.signal)
      })
      .then(
        (data) => {
          if (!controller.signal.aborted) setState({ data, error: null, loading: false })
        },
        (error) => {
          if (controller.signal.aborted || error?.name === 'AbortError') return
          setState((s) => ({ ...s, error, loading: false }))
        },
      )
    return () => controller.abort()
  }, [...deps, nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return { ...state, reload }
}

/**
 * Wraps a submit handler so it cannot run twice at once. Returns
 * `[run, pending]`; `run` resolves to the handler's result, or undefined
 * when a submission was already in progress.
 */
export function useSubmit(handler) {
  const busy = useRef(false)
  const latest = useRef(handler)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    latest.current = handler
  })

  const run = useCallback(async (...args) => {
    if (busy.current) return undefined
    busy.current = true
    setPending(true)
    try {
      return await latest.current(...args)
    } finally {
      busy.current = false
      setPending(false)
    }
  }, [])

  return [run, pending]
}
