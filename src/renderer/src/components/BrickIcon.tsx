import type { CSSProperties } from 'react'

// Back to front, so nearer studs overlap farther ones
const STUDS = [
  [50, 24],
  [31, 34],
  [69, 34],
  [50, 44]
]

/** Stand-in picture of a 2x2 brick until real 3D thumbnails exist. */
export function BrickIcon({ rgb, translucent = false }: { rgb: string; translucent?: boolean }) {
  return (
    <svg
      className={translucent ? 'brick translucent' : 'brick'}
      viewBox="0 0 100 90"
      style={{ '--brick': `#${rgb}` } as CSSProperties}
      aria-hidden="true"
    >
      <path className="face-top" d="M50 14 88 34 50 54 12 34Z" />
      <path className="face-left" d="M12 34 50 54V80L12 60Z" />
      <path className="face-right" d="M50 54 88 34V60L50 80Z" />
      {STUDS.map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <path className="face-left" d={`M${x - 9} ${y - 5}v5a9 5 0 0 0 18 0v-5Z`} />
          <ellipse className="face-top" cx={x} cy={y - 5} rx="9" ry="5" />
        </g>
      ))}
    </svg>
  )
}
