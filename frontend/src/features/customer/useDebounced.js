import { useEffect, useState } from 'react'

/** `value`, updated only after it has stopped changing for `delay` ms (search as you type). */
export function useDebounced(value, delay = 250) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return settled
}
