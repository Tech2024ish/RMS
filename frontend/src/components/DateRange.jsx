import { useMemo, useState } from 'react'
import { Input, SegmentedControl } from './ui'
import { addDays, formatShortDate, parseDate, toISODate } from '../utils/format'
import { useI18n } from '../i18n/I18nProvider'

const PRESETS = [
  { value: '7d', days: 7 },
  { value: '30d', days: 30 },
  { value: '60d', days: 60 },
  { value: 'custom' },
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
  const { t } = useI18n()
  const options = PRESETS.map((p) => ({ value: p.value, label: p.days ? t('ui.dateRange.days', { count: p.days }) : t('ui.dateRange.custom') }))
  return (
    <div className="row row--wrap">
      <SegmentedControl label={t('ui.dateRange.label')} value={range.preset} onChange={range.setPreset} options={options} />
      {range.preset === 'custom' && (
        <div className="row">
          <Input
            type="date"
            aria-label={t('ui.dateRange.start')}
            value={range.custom.start}
            max={range.custom.end}
            onChange={(e) => range.setCustom((c) => ({ ...c, start: e.target.value }))}
            style={{ width: 160 }}
          />
          <span className="text-subtle">{t('ui.dateRange.to')}</span>
          <Input
            type="date"
            aria-label={t('ui.dateRange.end')}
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
