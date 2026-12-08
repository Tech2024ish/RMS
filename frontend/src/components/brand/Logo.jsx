/*
 * Logo concept: a chef's toque, the universal sign of a working kitchen,
 * drawn in ember orange with an ink band. The wordmark "RMS" (Restaurant
 * Management System) is set in Plus Jakarta Sans ExtraBold.
 */
export function LogoMark({ size = 32, inverted = false }) {
  const band = inverted ? '#FFF6EC' : '#141B2D'
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <g fill="#F08A24">
        <circle cx="9.5" cy="13" r="5.5" />
        <circle cx="16" cy="9.5" r="6.5" />
        <circle cx="22.5" cy="13" r="5.5" />
        <rect x="8.5" y="13" width="15" height="9" rx="1.5" />
      </g>
      <path d="M13 15.5v4.5M19 15.5v4.5" stroke="#FFF6EC" strokeWidth="1.6" strokeLinecap="round" opacity="0.85" />
      <rect x="8.5" y="23" width="15" height="4" rx="1.6" fill={band} />
    </svg>
  )
}

export function Logo({ size = 32, inverted = false, showWordmark = true }) {
  return (
    <span className="logo" style={{ display: 'inline-flex', alignItems: 'center', gap: size * 0.28 }}>
      <LogoMark size={size} inverted={inverted} />
      {showWordmark && (
        <span
          aria-hidden="true"
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: size * 0.66,
            fontWeight: 800,
            lineHeight: 1,
            letterSpacing: '-0.02em',
            color: inverted ? '#fff' : 'var(--color-fg)',
          }}
        >
          RMS
        </span>
      )}
      <span className="sr-only">RMS, Restaurant Management System</span>
    </span>
  )
}
