import { useMemo, useRef, useState } from 'react'
import { IDITHER_BEDS, type IDitherPrinter } from '../../../shared/iditherBeds'
import { DEFAULT_SPACING, packPlates } from '../../../shared/plates'
import type { PlateColor, PlatePlan } from '../../../shared/types'
import type { Plates } from './usePlates'
import { plural } from '../plural'

// The outline cache uses nominal fit. Export packs again with the fitted solids.
function CombinedMap({ colors, plan, printer, spacing }: {
  colors: PlateColor[]
  plan: PlatePlan | null
  printer: IDitherPrinter
  spacing: number
}) {
  const bed = IDITHER_BEDS[printer]
  const preview = useMemo(() => {
    if (!plan) return null
    const rows = colors.flatMap((color, c) => color.items.map((item, i) => ({
      id: `${c}:${i}`, color, item, shape: plan.shapes[item.ldrawId]
    })))
    if (rows.some(row => !row.shape) || rows.reduce((sum, row) => sum + row.item.quantity, 0) > 10000) return null
    const packed = packPlates(rows.map(({ id, item, shape }) => ({
      id, count: item.quantity, width: shape.width, depth: shape.depth, height: 0
    })), bed, spacing)
    if (packed.tooBig.length || packed.plates.length > 1) return 'overflow'
    return { rows: new Map(rows.map(row => [row.id, row])), placements: packed.plates[0] ?? [] }
  }, [colors, plan, bed, spacing])
  if (!preview) return null
  if (preview === 'overflow') return <span className="warn">The preview exceeds one plate. Select fewer pieces or reduce spacing.</span>
  // Crop around the occupied area so details stay legible even for a single brick.
  let w = 0, d = 0
  for (const { id, x, y, turned } of preview.placements) {
    const { shape } = preview.rows.get(id)!
    w = Math.max(w, Math.abs(2 * x - bed.width) + (turned ? shape.depth : shape.width))
    d = Math.max(d, Math.abs(2 * y - bed.depth) + (turned ? shape.width : shape.depth))
  }
  return (
    <svg className="plate-map idither-map" role="img" aria-label="Combined plate preview in base colors"
      viewBox={`${(bed.width - w) / 2 - 2} ${(bed.depth - d) / 2 - 2} ${w + 4} ${d + 4}`}>
      <title>Top view · Nominal fit and base colors. Review artwork in iDither.</title>
      <g transform={`translate(0 ${bed.depth}) scale(1 -1)`}>
        {preview.placements.map(({ id, x, y, turned }, i) => {
          const { color, item, shape } = preview.rows.get(id)!
          return <g key={i} transform={`translate(${x} ${y}) rotate(${turned ? 90 : 0})`}>
            <title>{item.label} · {color.name}</title>
            <path className="piece" fill={'#' + color.rgb} d={shape.outline} />
            <path className="piece-top" d={shape.top} />
          </g>
        })}
      </g>
    </svg>
  )
}

export function IDitherPlate({ colors, plates, ready, unresolved, omitted }: {
  colors: PlateColor[]
  plates: Plates
  ready: boolean
  unresolved: string[]
  omitted: number
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const [printer, setPrinter] = useState<IDitherPrinter>('u1')
  const [designs, setDesigns] = useState(true)
  const items = colors.flatMap(color => color.items)
  const count = items.reduce((sum, item) => sum + item.quantity, 0)
  const patterns = items.filter(item => item.artworkId)
  const unknown = colors.filter(c => c.name.startsWith('Unknown color ') || c.id < 0)
  const disabled = !ready || !count || !!plates.job

  return (
    <>
      <button disabled={disabled} onClick={() => {
        setOpen(true)
        dialog.current?.showModal()
      }}>Export for iDither</button>
      <dialog className="idither" ref={dialog} aria-labelledby="idither-title" onClose={() => setOpen(false)}>
        <header>
          <h2 id="idither-title">Export for iDither</h2>
          <button onClick={() => dialog.current?.close()}>Close</button>
        </header>
        <div className="idither-summary">
          {open && <CombinedMap colors={colors} plan={plates.plan} printer={printer}
            spacing={plates.settings?.spacing ?? DEFAULT_SPACING} />}
          <div>
            <strong>{count} {plural(count, 'piece')} · {colors.length} base {plural(colors.length, 'color')}</strong>
            <p>Save all selected pieces on one plate. Each original color gets a separate filament slot.</p>
            <label className="field">
              Printer
              <select value={printer} onChange={e => setPrinter(e.target.value as IDitherPrinter)}>
                {Object.entries(IDITHER_BEDS).map(([id, bed]) =>
                  <option key={id} value={id}>{bed.label} · {bed.width} × {bed.depth} mm</option>
                )}
              </select>
            </label>
          </div>
        </div>
        {patterns.length > 0 && (
          <label className="field">
            <input type="checkbox" checked={designs} onChange={e => setDesigns(e.target.checked)} />
            Include printed designs
          </label>
        )}
        {designs && patterns.length > 0 && (
          <p className="muted">Decorated pieces export upright unless you choose a rotation. Check the artwork in iDither.</p>
        )}
        {unresolved.length > 0 && <p className="warn">No matching artwork for {unresolved.join(', ')}. These pieces will be plain.</p>}
        {omitted > 0 && <p className="warn">{omitted} unavailable {plural(omitted, 'piece')} excluded. Review the parts list.</p>}
        {unknown.length > 0 && <p className="warn">No source swatch for {unknown.map(c => c.id).join(', ')}. Check the CSV colors.</p>}
        <p className="muted">The preview shows base colors and approximate placement. Export checks fit using the final geometry.</p>
        <button className="primary" disabled={disabled || unknown.length > 0} onClick={() => {
          dialog.current?.close()
          plates.saveIDither(printer, designs)
        }}>Save 3MF</button>
      </dialog>
    </>
  )
}
