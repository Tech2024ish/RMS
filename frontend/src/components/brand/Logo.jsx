import { useId } from 'react'

/*
 * Logo concept: an italic, forward-leaning "RMS" wordmark cut by a speed
 * line, riding an ember swoosh, with a scatter of "data pixels" breaking
 * off the top-right corner. Tagline: "Manage Smart. Serve Better."
 *
 * Drawn as SVG so it stays crisp at every size and works on light and dark
 * surfaces. Colours come from the platform tokens: ink for the letters
 * (follows --color-fg, so dark mode flips it), ember for swoosh and pixels.
 */

const EMBER = 'var(--ember-500, #F08A24)'
const TAGLINE = 'Manage Smart. Serve Better.'

// Pixel scatter, top-right of the wordmark: [x, y, size]
const PIXELS = [
  [97, 1, 5],
  [91, 5, 4],
  [97, 8.5, 3.5],
  [92, 11, 3],
  [87.5, 14, 2.5],
]

function Swoosh() {
  return <path d="M1 39 C 16 15, 50 2, 101 4.5 C 54 9, 21 20.5, 7.5 39 Z" fill={EMBER} />
}

/** Square app mark: italic "R" on an ink tile with swoosh and pixels. */
export function LogoMark({ size = 32, inverted = false }) {
  const tile = inverted ? '#FFFFFF' : 'var(--ink-900, #141B2D)'
  const letter = inverted ? 'var(--ink-900, #141B2D)' : '#FFFFFF'
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" fill={tile} />
      <path d="M3 29 C 9 17, 17 9.5, 28 7.5 C 19 11, 11 18, 7.5 29 Z" fill={EMBER} />
      <text
        x="15.5"
        y="24.5"
        textAnchor="middle"
        fontFamily="var(--font-display, 'Plus Jakarta Sans', system-ui, sans-serif)"
        fontStyle="italic"
        fontWeight="800"
        fontSize="20"
        fill={letter}
      >
        R
      </text>
      <rect x="24" y="3.5" width="3.5" height="3.5" rx="0.6" fill={EMBER} />
      <rect x="27.5" y="7.5" width="2.5" height="2.5" rx="0.5" fill={EMBER} />
    </svg>
  )
}

/**
 * Full lockup. `size` is the height of the wordmark, matching the old API.
 * Pass `tagline` to show "Manage Smart. Serve Better." underneath.
 */
export function Logo({ size = 32, inverted = false, showWordmark = true, tagline = false }) {
  const maskId = useId()
  if (!showWordmark) return <LogoMark size={size} inverted={inverted} />

  const ink = inverted ? '#FFFFFF' : 'var(--color-fg, #141B2D)'
  const width = (size * 104) / 40

  return (
    <span className="logo" style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1 }}>
      <svg width={width} height={size} viewBox="0 0 104 40" aria-hidden="true" focusable="false" style={{ overflow: 'visible' }}>
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="104" height="40">
          <rect width="104" height="40" fill="#fff" />
          {/* speed line cutting through the letters */}
          <path d="M0 21.2 L104 19.6" stroke="#000" strokeWidth="1.6" />
        </mask>
        <Swoosh />
        <text
          x="5"
          y="34"
          textLength="78"
          lengthAdjust="spacingAndGlyphs"
          fontFamily="var(--font-display, 'Plus Jakarta Sans', system-ui, sans-serif)"
          fontStyle="italic"
          fontWeight="800"
          fontSize="34"
          fill={ink}
          mask={`url(#${maskId})`}
        >
          RMS
        </text>
        {PIXELS.map(([x, y, s]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={s} height={s} rx={s * 0.15} fill={EMBER} />
        ))}
      </svg>
      {tagline && (
        <span
          aria-hidden="true"
          style={{
            marginTop: size * 0.08,
            fontFamily: 'var(--font-sans, Inter, system-ui, sans-serif)',
            fontStyle: 'italic',
            fontWeight: 500,
            fontSize: Math.max(10, size * 0.26),
            letterSpacing: '0.01em',
            color: inverted ? 'rgba(255,255,255,0.82)' : 'var(--color-fg, #141B2D)',
            whiteSpace: 'nowrap',
          }}
        >
          {TAGLINE}
        </span>
      )}
      <span className="sr-only">RMS, Restaurant Management System{tagline ? `. ${TAGLINE}` : ''}</span>
    </span>
  )
}
