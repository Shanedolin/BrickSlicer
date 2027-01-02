import type { ReactNode } from 'react'
import type { Selection } from '../../../shared/project'
import { designFor } from '../../../shared/ldraw/design'
import { printCount } from '../../../shared/project'
import type { ColorInfo, PartLine, PrintCheck, Resolution } from '../../../shared/types'
import { plural } from '../plural'
import { Thumbnail } from './Thumbnail'

interface CardProps {
  line: PartLine
  color: ColorInfo
  resolution: Resolution | undefined
  /** Why this part can't be turned into a printable solid */
  problem: string | null
  selection: Selection
  viewing: boolean
  onView: (key: string) => void
  onToggle: (key: string, include: boolean) => void
}

function PartCard({ line, color, resolution, problem, selection, viewing, onView, onToggle }: CardProps) {
  const picking = selection.mode === 'some'
  const excluded = picking && selection.excluded.has(line.key)
  const quantity = selection.includeSpares ? line.quantity : line.quantity - line.spares
  const match = resolution?.match
  const classes = ['card', printCount(line, selection) === 0 && 'off', viewing && 'viewing']

  return (
    <div className={classes.filter(Boolean).join(' ')}>
      <button className="card-main" aria-pressed={viewing} onClick={() => onView(line.key)}>
        <Thumbnail ldrawId={match?.ldrawId} color={color} />
        <span className="part-id">{line.part}</span>
        <span className="part-name" title={line.name ?? undefined}>
          {line.name ?? 'Name not found'}
        </span>
        {line.printed && match?.kind !== 'custom' ? (
          <span className="badge" title="STL and ordinary Bambu exports use the base color. The iDither export can include matching flat designs.">
            {designFor(line, resolution) ? 'LDraw design' : 'Prints plain'}
          </span>
        ) : (
          match &&
          match.kind !== 'exact' && (
            <span className="badge" title={match.name}>
              {match.kind === 'custom' ? 'Your STL' : `Uses ${match.ldrawId}`}
            </span>
          )
        )}
        {match?.unofficial && (
          <span className="badge" title="From the unofficial library, not yet reviewed">
            Unofficial
          </span>
        )}
        {problem && (
          <span className="badge warn" title={problem}>
            Can't print
          </span>
        )}
        {line.spares > 0 && <span className="spares">includes {line.spares} spare</span>}
      </button>
      <span className="qty">×{quantity}</span>
      {picking && (
        <button
          className={excluded ? 'check' : 'check on'}
          aria-pressed={!excluded}
          aria-label={`Print ${line.part}`}
          onClick={() => onToggle(line.key, excluded)}
        >
          {excluded ? '' : '✓'}
        </button>
      )}
    </div>
  )
}

interface TrayProps {
  color: ColorInfo
  /** Every printable line of this color */
  lines: PartLine[]
  /** The ones that match the current search and filter */
  shown: PartLine[]
  resolutions: Record<string, Resolution>
  checks: Record<string, PrintCheck>
  /** Filament weight for this color, once known */
  weight: string | null
  selection: Selection
  viewingKey: string | undefined
  collapsed: boolean
  comparison: ReactNode
  onCollapse: () => void
  onView: (key: string) => void
  onToggle: (keys: string[], include: boolean) => void
}

export function ColorTray(props: TrayProps) {
  const { color, lines, selection, collapsed, onToggle } = props
  const pieces = lines.reduce((sum, line) => sum + printCount(line, selection), 0)
  const on = pieces > 0

  return (
    <section className="tray" id={`color-${color.id}`} style={{ borderLeftColor: `#${color.rgb}` }}>
      <header>
        <button className="collapse" aria-expanded={!collapsed} onClick={props.onCollapse}>
          <span className="chevron" aria-hidden="true">
            {collapsed ? '▸' : '▾'}
          </span>
          <h2>{color.name}</h2>
          <span className="muted">
            {pieces} {plural(pieces, 'piece')}
            {props.weight && `, ${props.weight}`}
          </span>
        </button>
        <label className="switch">
          <input
            type="checkbox"
            checked={on}
            onChange={() => onToggle(lines.map((line) => line.key), !on)}
          />
          <span className="track" />
          Print
        </label>
      </header>
      {props.comparison}
      {!collapsed && (
        <div className="grid">
          {props.shown.map((line) => (
            <PartCard
              key={line.key}
              line={line}
              color={color}
              resolution={props.resolutions[line.part]}
              problem={props.checks[props.resolutions[line.part]?.match?.ldrawId ?? '']?.error ?? null}
              selection={selection}
              viewing={props.viewingKey === line.key}
              onView={props.onView}
              onToggle={(key, include) => onToggle([key], include)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
