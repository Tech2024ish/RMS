/*
 * Opening state from a restaurant's published weekly hours.
 *
 * `hours` is `restaurant.settings.hours` (hoursFromApi in data/remote.js): seven rows,
 * Monday first, each { open, from: 'HH:MM', to: 'HH:MM' }, or null when the restaurant
 * has not published hours. A closing time at or before the opening time runs past
 * midnight (11:00–00:00, 18:00–02:00).
 */

/** Monday = 0, as in the API. */
export const weekdayOf = (date) => (date.getDay() + 6) % 7

const hhmm = (date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`

const overnight = (row) => row.to <= row.from

/**
 * { known: false } without published hours; otherwise
 * { known: true, open, closesAt? , opensAt?, opensInDays?, opensWeekday? }.
 * opensInDays is 0 when the restaurant opens later today.
 */
export function openState(hours, now = new Date()) {
  if (!Array.isArray(hours) || hours.length !== 7) return { known: false }
  const day = weekdayOf(now)
  const time = hhmm(now)
  const todayRow = hours[day]
  const yesterday = hours[(day + 6) % 7]

  // Still open from yesterday's late service (e.g. 18:00–02:00, now 01:00).
  if (yesterday?.open && overnight(yesterday) && time < yesterday.to) return { known: true, open: true, closesAt: yesterday.to }
  if (todayRow?.open && time >= todayRow.from && (overnight(todayRow) || time < todayRow.to)) return { known: true, open: true, closesAt: todayRow.to }
  if (todayRow?.open && time < todayRow.from) return { known: true, open: false, opensAt: todayRow.from, opensInDays: 0, opensWeekday: day }

  for (let offset = 1; offset <= 7; offset++) {
    const weekday = (day + offset) % 7
    if (hours[weekday]?.open) return { known: true, open: false, opensAt: hours[weekday].from, opensInDays: offset, opensWeekday: weekday }
  }
  return { known: true, open: false }
}

/** True when the restaurant is open at `time` ('HH:MM') on the day of `now`. */
export function openAt(hours, time, now = new Date()) {
  const [h, m] = time.split(':').map(Number)
  const at = new Date(now)
  at.setHours(h, m, 0, 0)
  return openState(hours, at).open === true
}
