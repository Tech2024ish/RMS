import { useEffect, useState } from 'react'

/**
 * Current time as state, refreshed on an interval. Components read time from
 * here instead of calling Date.now() while rendering, so renders stay pure and
 * "minutes ago" labels keep moving.
 */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

export const DAY_MS = 86_400_000
