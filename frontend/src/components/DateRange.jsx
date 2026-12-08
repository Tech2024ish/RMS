import { useMemo, useState } from 'react'
import { Input, SegmentedControl } from './ui'
import { addDays, formatShortDate, parseDate, toISODate } from '../utils/format'

const PRESETS = [
  { value: '7d', label: '7 days', days: 7 },
  { value: '30d', label: '30 days', days: 30 },
  { value: '60d', label: '60 days', days: 60 },
  { value: 'custom', label: 'Custom' },
]

/**
 * Report date range with presets. Also returns the previous period of the
 * same length so KPIs can show change.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useDateRange(initial = '30d') {
  const [preset, setPreset] = useState(initial)
  const [custom, setCustom] = useState(() => ({ start: toISODate(addDays(new Date(), -13)), end: toISODate(new Date()) }))

  return useMemo(() => {
    const p = PRESETS.find((x) => x.value === preset)
    const end = preset === 'custom' ? custom.end : toISODate(new Date())
    const start = preset === 'custom' ? custom.start : toISODate(addDays(new Date(), -(p.days - 1)))
    const length = Math.round((parseDate(end) - parseDate(start)) / 86400000) + 1
    const previous = { start: toISODate(addDays(parseDate(start), -length)), end: toISODate(addDays(parseDate(start), -1)) }
    return { preset, setPreset, start, end, length, previous, custom, setCustom, label: `${formatShortDate(start)} – ${formatShortDate(end)}` }
  }, [preset, custom])
}

export function DateRangeFilter({ range }) {
  return (
    <div className="row row--wrap">
      <SegmentedControl label="Date range" value={range.preset} onChange={range.setPreset} options={PRESETS} />
      {range.preset === 'custom' && (
        <div className="row">
          <Input
            type="date"
            aria-label="Start date"
            value={range.custom.start}
            max={range.custom.end}
            onChange={(e) => range.setCustom((c) => ({ ...c, start: e.target.value }))}
            style={{ width: 160 }}
          />
          <span className="text-subtle">to</span>
          <Input
            type="date"
            aria-label="End date"
            value={range.custom.end}
            min={range.custom.start}
            max={toISODate(new Date())}
            onChange={(e) => range.setCustom((c) => ({ ...c, end: e.target.value }))}
            style={{ width: 160 }}
          />
        </div>
      )}
    </div>
  )
}
