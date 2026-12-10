/*
 * Dependency-free SVG charts. They scale to their container through a
 * viewBox and expose a keyboard- and pointer-friendly tooltip.
 * Colours come from the --chart-* tokens so they follow the theme.
 */
import { useEffect, useId, useRef, useState } from 'react'
import { translate } from '../../i18n/runtime'

const PAD = { top: 16, right: 12, bottom: 28, left: 48 }

/** Draw at the container's real pixel width so text stays 11px on every screen. */
function useWidth(fallback = 640) {
  const ref = useRef(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(260, Math.round(entry.contentRect.width))))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

function niceMax(value) {
  if (value <= 0) return 1
  const exp = 10 ** Math.floor(Math.log10(value))
  const n = value / exp
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * exp
}

/** Gridlines at round values: 5 steps for 1/5/10-led maxima, 4 steps for 2-led. */
function ticks(max) {
  const lead = max / 10 ** Math.floor(Math.log10(max))
  const count = lead === 2 ? 4 : 5
  return Array.from({ length: count + 1 }, (_, i) => (max / count) * i)
}

/**
 * series: [{ key, label, color }]; data: [{ label, [key]: number }]
 * Draws an area for the first series and lines for the rest.
 */
export function TrendChart({ data, series, height = 260, formatValue = (v) => v, formatAxis = formatValue }) {
  const [active, setActive] = useState(null)
  const [ref, W] = useWidth()
  const gradientId = useId()
  const innerW = W - PAD.left - PAD.right
  const innerH = height - PAD.top - PAD.bottom
  const max = niceMax(Math.max(...data.flatMap((d) => series.map((s) => d[s.key] ?? 0))))
  const x = (i) => PAD.left + (data.length <= 1 ? innerW / 2 : (i / (data.length - 1)) * innerW)
  const y = (v) => PAD.top + innerH - (v / max) * innerH
  const labelEvery = Math.ceil(data.length / Math.max(3, Math.floor(W / 90)))

  const path = (key) => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[key] ?? 0).toFixed(1)}`).join(' ')

  const onMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const rel = ((e.clientX - rect.left) / rect.width) * W
    const i = Math.round(((rel - PAD.left) / innerW) * (data.length - 1))
    setActive(Math.max(0, Math.min(data.length - 1, i)))
  }

  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <svg
        className="chart"
        viewBox={`0 0 ${W} ${height}`}
        height={height}
        role="img"
        aria-label={`Trend of ${series.map((s) => s.label).join(' and ')}`}
        onMouseMove={onMove}
        onMouseLeave={() => setActive(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={series[0].color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={series[0].color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks(max).map((t) => (
          <g key={t}>
            <line className="chart__grid" x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} strokeDasharray={t ? '3 4' : undefined} />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
              {formatAxis(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) =>
          i % labelEvery === 0 || i === data.length - 1 ? (
            <text key={d.label} x={x(i)} y={height - 8} textAnchor="middle">
              {d.label}
            </text>
          ) : null,
        )}
        <path d={`${path(series[0].key)} L${x(data.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill={`url(#${gradientId})`} />
        {series.map((s, idx) => (
          <path
            key={s.key}
            d={path(s.key)}
            fill="none"
            stroke={s.color}
            strokeWidth={idx === 0 ? 2.25 : 1.75}
            strokeDasharray={idx === 0 ? undefined : '5 4'}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {active !== null && (
          <g>
            <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + innerH} stroke="var(--color-line-strong)" />
            {series.map((s) => (
              <circle key={s.key} cx={x(active)} cy={y(data[active][s.key] ?? 0)} r="4" fill="var(--color-surface)" stroke={s.color} strokeWidth="2" />
            ))}
          </g>
        )}
      </svg>
      {active !== null && (
        <div className="chart-tooltip" style={{ left: `${(x(active) / W) * 100}%`, top: `${(y(data[active][series[0].key] ?? 0) / height) * 100}%` }}>
          <div className="strong">{data[active].tooltipLabel ?? data[active].label}</div>
          {series.map((s) => (
            <div key={s.key}>
              <span className="chart-legend__swatch" style={{ background: s.color }} />
              {s.label}: <span className="tabular strong">{formatValue(data[active][s.key] ?? 0)}</span>
            </div>
          ))}
        </div>
      )}
      {series.length > 1 && (
        <div className="chart-legend" style={{ marginTop: 8 }}>
          {series.map((s) => (
            <span key={s.key}>
              <span className="chart-legend__swatch" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

/** Vertical bars. data: [{ label, value, color? }] */
export function BarChart({ data, height = 220, color = 'var(--chart-2)', formatValue = (v) => v }) {
  const [active, setActive] = useState(null)
  const [ref, W] = useWidth()
  const innerW = W - PAD.left - PAD.right
  const innerH = height - PAD.top - PAD.bottom
  const max = niceMax(Math.max(...data.map((d) => d.value)))
  const band = innerW / data.length
  const barW = Math.min(36, band * 0.62)
  const y = (v) => PAD.top + innerH - (v / max) * innerH
  const labelEvery = Math.ceil(data.length / Math.max(3, Math.floor(W / 70)))
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <svg className="chart" viewBox={`0 0 ${W} ${height}`} height={height} role="img" aria-label={translate('ui.barChart')} onMouseLeave={() => setActive(null)}>
        {ticks(max).map((t) => (
          <g key={t}>
            <line className="chart__grid" x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} strokeDasharray={t ? '3 4' : undefined} />
            <text x={PAD.left - 8} y={y(t) + 4} textAnchor="end">
              {formatValue(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.left + band * i + band / 2
          return (
            <g key={d.label} onMouseEnter={() => setActive(i)}>
              <rect x={PAD.left + band * i} y={PAD.top} width={band} height={innerH} fill="transparent" />
              <rect
                x={cx - barW / 2}
                y={y(d.value)}
                width={barW}
                height={Math.max(0, PAD.top + innerH - y(d.value))}
                rx="4"
                fill={d.color ?? color}
                opacity={active === null || active === i ? 1 : 0.45}
              />
              {(i % labelEvery === 0) && (
                <text x={cx} y={height - 8} textAnchor="middle">
                  {d.label}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {active !== null && (
        <div className="chart-tooltip" style={{ left: `${((PAD.left + band * active + band / 2) / W) * 100}%`, top: `${(y(data[active].value) / height) * 100}%` }}>
          <div className="strong">{data[active].label}</div>
          <div className="tabular">{formatValue(data[active].value)}</div>
        </div>
      )}
    </div>
  )
}

/** Ranked horizontal bars rendered with HTML for crisp labels. data: [{ label, value, hint }] */
export function RankedBars({ data, formatValue = (v) => v, color = 'var(--chart-1)' }) {
  const max = Math.max(...data.map((d) => d.value), 1)
  return (
    <ol className="stack" style={{ '--gap': '14px' }}>
      {data.map((d, i) => (
        <li key={d.label}>
          <div className="row row--between text-sm" style={{ marginBottom: 6 }}>
            <span className="row" style={{ '--gap': '10px', minWidth: 0 }}>
              <span className="text-subtle tabular" style={{ width: 16 }}>
                {i + 1}
              </span>
              <span className="truncate strong">{d.label}</span>
            </span>
            <span className="tabular text-muted">{formatValue(d.value)}</span>
          </div>
          <div className="progress" style={{ height: 6 }}>
            <div className="progress__bar" style={{ width: `${(d.value / max) * 100}%`, background: color }} />
          </div>
          {d.hint && <p className="text-xs text-subtle" style={{ marginTop: 4 }}>{d.hint}</p>}
        </li>
      ))}
    </ol>
  )
}

/** Donut with centre label. data: [{ label, value, color }] */
export function DonutChart({ data, size = 180, centerLabel, centerValue, formatValue = (v) => v }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1
  const r = 70
  const c = 2 * Math.PI * r
  const offsets = data.reduce((acc, d, i) => [...acc, i ? acc[i - 1] + (data[i - 1].value / total) * c : 0], [])
  return (
    <div className="row row--wrap" style={{ '--gap': '24px', justifyContent: 'center' }}>
      <svg viewBox="0 0 180 180" width={size} height={size} role="img" aria-label={data.map((d) => `${d.label} ${formatValue(d.value)}`).join(', ')}>
        <circle cx="90" cy="90" r={r} fill="none" stroke="var(--color-surface-sunken)" strokeWidth="18" />
        {data.map((d, i) => {
          const len = (d.value / total) * c
          return (
            <circle
              key={d.label}
              cx="90"
              cy="90"
              r={r}
              fill="none"
              stroke={d.color}
              strokeWidth="18"
              strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
              strokeDashoffset={-offsets[i]}
              transform="rotate(-90 90 90)"
            />
          )
        })}
        <text x="90" y="86" textAnchor="middle" style={{ fontSize: 22, fontWeight: 600, fill: 'var(--color-fg)' }}>
          {centerValue}
        </text>
        <text x="90" y="106" textAnchor="middle" style={{ fontSize: 11, fill: 'var(--color-fg-subtle)' }}>
          {centerLabel}
        </text>
      </svg>
      <ul className="stack" style={{ '--gap': '8px', minWidth: 160 }}>
        {data.map((d) => (
          <li key={d.label} className="row row--between text-sm" style={{ '--gap': '16px' }}>
            <span>
              <span className="chart-legend__swatch" style={{ background: d.color }} />
              {d.label}
            </span>
            <span className="tabular strong">{formatValue(d.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Tiny inline trend for stat tiles. */
export function Sparkline({ values, color = 'var(--chart-1)', width = 96, height = 28 }) {
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * width},${height - ((v - min) / (max - min || 1)) * height}`).join(' ')
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}
