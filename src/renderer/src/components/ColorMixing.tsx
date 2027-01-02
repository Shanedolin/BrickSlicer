import { useMemo, useState } from 'react'
import { IDITHER_BEDS, type IDitherPrinter } from '../../../shared/iditherBeds'
import { DEFAULT_SPACING, packPlates } from '../../../shared/plates'
import type { PlateColor, PlatePlan } from '../../../shared/types'
import { plural } from '../plural'
import type { Plates } from './usePlates'

/** Roughly what each file will hold. The export packs again with the fitted solids. */
function arrange(colors: PlateColor[], plan: PlatePlan, printer: IDitherPrinter, spacing: number) {
  const rows = colors.flatMap((color, c) =>
    color.items.map((item, i) => ({ id: `${c}:${i}`, color, item, shape: plan.shapes[item.ldrawId] }))
  )
  if (rows.some((row) => !row.shape) || rows.reduce((sum, row) => sum + row.item.quantity, 0) > 10000) return null
  const packed = packPlates(
    rows.map(({ id, item, shape }) => ({ id, count: item.quantity, width: shape.width, depth: shape.depth, height: 0 })),
    IDITHER_BEDS[printer],
    spacing
  )
  return { rows: new Map(rows.map((row) => [row.id, row])), ...packed }
}

/** Opens the color-mixing section and scrolls down to it. */
export function showColorMixing(): void {
  const section = document.getElementById('color-mixing')!
  const details = section.querySelector('details')!
  const scroll = (): void => section.scrollIntoView({ behavior: 'smooth' })
  if (details.open) return scroll()
  // The plate pictures are only drawn once it's open, so wait for them
  details.addEventListener('toggle', () => requestAnimationFrame(scroll), { once: true })
  details.open = true
}

interface Props {
  colors: PlateColor[]
  plates: Plates
  ready: boolean
  /** Printed parts the library has no design for */
  unresolved: string[]
  /** Pieces that can't be printed at all */
  omitted: number
}

/** iDither's export, kept apart from everything made for ordinary printing. */
export function ColorMixing({ colors, plates, ready, unresolved, omitted }: Props) {
  const [open, setOpen] = useState(false)
  const [printer, setPrinter] = useState<IDitherPrinter>('u1')
  const [designs, setDesigns] = useState(true)
  const spacing = plates.settings?.spacing ?? DEFAULT_SPACING
  const arranged = useMemo(
    () => (open && plates.plan ? arrange(colors, plates.plan, printer, spacing) : null),
    [open, colors, plates.plan, printer, spacing]
  )

  const items = colors.flatMap((color) => color.items)
  const count = items.reduce((sum, item) => sum + item.quantity, 0)
  const patterned = items.some((item) => item.artworkId)
  const unknown = colors.filter((color) => color.name.startsWith('Unknown color ') || color.id < 0)
  const files = arranged?.plates.length ?? 0
  const bed = IDITHER_BEDS[printer]

  return (
    <section className="color-mixing" id="color-mixing">
      <details className="panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          <h2>Color-mixing printers</h2>
          <span className="muted">Export for iDither</span>
        </summary>

        <p>
          For printers that blend filaments as they print, such as the Snapmaker U1.{' '}
          <a href="https://idither.com/bricks" target="_blank" rel="noreferrer">
            iDither
          </a>{' '}
          is a separate website. BrickSlicer saves the files on your computer. You need an iDither account to download
          what it makes.
        </p>

        <div className="toolbar">
          <label className="field">
            Printer
            <select value={printer} onChange={(event) => setPrinter(event.target.value as IDitherPrinter)}>
              {Object.entries(IDITHER_BEDS).map(([id, { label }]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {patterned && (
            <label className="switch">
              <input type="checkbox" checked={designs} onChange={(event) => setDesigns(event.target.checked)} />
              <span className="track" />
              Include printed designs
            </label>
          )}
        </div>

        {unresolved.length > 0 && (
          <p className="warn" title={unresolved.join(', ')}>
            {unresolved.length} printed {plural(unresolved.length, 'part')} will be plain: there's no design to use.
          </p>
        )}
        {omitted > 0 && (
          <p className="warn">
            {omitted} {plural(omitted, 'piece')} can't be printed and {omitted === 1 ? 'is' : 'are'} left out.
          </p>
        )}
        {unknown.length > 0 && (
          <p className="warn">No color is listed for {unknown.map((color) => color.id).join(', ')}. Check the CSV.</p>
        )}
        {arranged && arranged.tooBig.length > 0 && <p className="warn">Some parts are too big for this printer.</p>}

        <div className="toolbar">
          <button
            className="primary"
            disabled={!ready || !count || !!plates.job || unknown.length > 0 || !!arranged?.tooBig.length}
            onClick={() => plates.saveIDither(printer, designs)}
          >
            {files > 1 ? `Save ${files} files` : 'Save 3MF'}
          </button>
          <span className="muted">
            {count} {plural(count, 'piece')} · {colors.length} {plural(colors.length, 'color')}
            {files > 1 && ' · one file for each plate'}
          </span>
        </div>

        {arranged && (
          <div className="plate-row">
            {arranged.plates.map((placements, p) => (
              <div className="plate" key={p}>
                <svg className="plate-map" viewBox={`0 0 ${bed.width} ${bed.depth}`}>
                  <g transform={`translate(0 ${bed.depth}) scale(1 -1)`}>
                    <rect className="bed" width={bed.width} height={bed.depth} />
                    {placements.map(({ id, x, y, turned }, i) => {
                      const { color, item, shape } = arranged.rows.get(id)!
                      return (
                        <g key={i} transform={`translate(${x} ${y}) rotate(${turned ? 90 : 0})`}>
                          <title>
                            {item.label} · {color.name}
                          </title>
                          <path className="piece" fill={`#${color.rgb}`} d={shape.outline} fillRule="evenodd" />
                          <path className="piece-top" d={shape.top} fillRule="evenodd" />
                        </g>
                      )
                    })}
                  </g>
                </svg>
                <span className="muted">
                  Plate {p + 1} · {placements.length} {plural(placements.length, 'piece')}
                </span>
              </div>
            ))}
          </div>
        )}
      </details>
    </section>
  )
}
