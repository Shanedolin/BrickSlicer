import { useEffect, useMemo, useRef, useState } from 'react'
import type { Bed, Placement } from '../../../shared/plates'
import type { PlateColor } from '../../../shared/types'
import { duration } from '../duration'
import { plural } from '../plural'
import type { Plates } from './usePlates'

interface Drawn {
  bed: Bed
  items: Placement[]
  hex: string
  labels: Map<string, string>
  /** LDraw number to its shape's id in the page */
  shapes: Map<string, number>
}

/** Bambu's setting names, with what Bambu Studio's own menu calls them where that differs */
const BED_NAMES: Record<string, string> = {
  'Supertack Plate': 'Cool Plate SuperTack',
  'High Temp Plate': 'Smooth PEI / High Temp Plate'
}

/** A build plate seen from above, front edge at the bottom. */
function PlateMap({ bed, items, hex, labels, shapes }: Drawn) {
  return (
    <svg className="plate-map" viewBox={`0 0 ${bed.width} ${bed.depth}`}>
      <g transform={`translate(0 ${bed.depth}) scale(1 -1)`}>
        <rect className="bed" width={bed.width} height={bed.depth} />
        {bed.keepOut.map((area, i) => (
          <rect key={i} className="keep-out" x={area.x} y={area.y} width={area.width} height={area.depth}>
            <title>Kept clear: the printer's filament cutter</title>
          </rect>
        ))}
        {items.map(({ id, x, y, turned }, i) => (
          <g key={i} transform={`translate(${x} ${y}) rotate(${turned ? 90 : 0})`}>
            <title>{labels.get(id)}</title>
            <use className="piece" href={`#outline-${shapes.get(id)}`} fill={`#${hex}`} />
            <use className="piece-top" href={`#top-${shapes.get(id)}`} />
          </g>
        ))}
      </g>
    </svg>
  )
}

export function PlatesSection({ plates, colors }: { plates: Plates; colors: PlateColor[] }) {
  const { setup, settings, plan } = plates
  const [enlarged, setEnlarged] = useState<{ colorId: number; plate: number } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (enlarged) dialog.current?.showModal()
  }, [enlarged])

  const shapes = useMemo(
    () => new Map(Object.keys(plan?.shapes ?? {}).map((id, n) => [id, n])),
    [plan]
  )
  const bed = setup?.printers.find((printer) => printer.name === settings?.printer)?.bed

  const drawn = (colorId: number, plate: number): Drawn | null => {
    const color = colors.find((c) => c.id === colorId)
    const items = plan?.colors.find((c) => c.id === colorId)?.plates[plate]
    if (!color || !items || !bed) return null
    return {
      bed,
      items,
      hex: color.filament.hex,
      labels: new Map(color.items.map((item) => [item.ldrawId, item.label])),
      shapes
    }
  }
  const big = enlarged && drawn(enlarged.colorId, enlarged.plate)

  return (
    <section className="plates-section" id="plates">
      <div className="section-title">
        <h2>Single-color plates</h2>
      </div>

      {setup && settings && (
        <div className="toolbar">
          <label className="field">
            Printer
            <select value={settings.printer} onChange={(e) => plates.change({ printer: e.target.value })}>
              {setup.printers.map((printer) => (
                <option key={printer.name} value={printer.name}>
                  {printer.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field" title="Sets the bed temperature. Match the plate on your printer.">
            Build plate
            <select value={settings.bedType} onChange={(e) => plates.change({ bedType: e.target.value })}>
              {setup.bedTypes.map((type) => (
                <option key={type} value={type}>
                  {BED_NAMES[type] ?? type}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Space between parts
            <input
              type="number"
              min={1}
              max={20}
              step={0.5}
              defaultValue={settings.spacing}
              onChange={(event) => {
                const spacing = event.target.valueAsNumber
                if (spacing >= 1 && spacing <= 20) plates.change({ spacing })
              }}
            />
            mm
          </label>
        </div>
      )}

      {setup && !setup.bambu && (
        <p className="warn">Bambu Studio wasn't found. You can still export iDither 3MFs and plate STLs.</p>
      )}
      {plates.error && <p className="warn">{plates.error}</p>}

      <div className="toolbar">
        <button
          className="primary"
          disabled={!plan || !setup?.bambu}
          title="Every color in one Bambu Studio project"
          onClick={() => plates.open()}
        >
          Open in One Project
        </button>
        <button disabled={!plan || !setup?.bambu} onClick={() => plates.save('projects')}>
          Download all Bambu projects
        </button>
        <button disabled={!plan} onClick={() => plates.save('stls')}>
          Download plate STLs (.zip)
        </button>
        {plates.slicing ? (
          <span className="progress" role="status">
            <progress value={plates.slicing.done} max={plates.slicing.total} />
            Slicing color {plates.slicing.done + 1} of {plates.slicing.total}
            <button onClick={() => void window.api.cancelEstimate()}>Cancel</button>
          </span>
        ) : plates.total ? (
          <span className="muted">
            {duration(plates.total.seconds)} · {Math.round(plates.total.grams)} g
          </span>
        ) : (
          <button disabled={!plan || !setup?.bambu} onClick={plates.slice}>
            Calculate print time
          </button>
        )}
      </div>

      <svg className="shape-store" aria-hidden="true">
        <defs>
          {[...shapes].map(([ldrawId, n]) => (
            <g key={ldrawId}>
              <path id={`outline-${n}`} d={plan!.shapes[ldrawId].outline} fillRule="evenodd" />
              <path id={`top-${n}`} d={plan!.shapes[ldrawId].top} fillRule="evenodd" />
            </g>
          ))}
        </defs>
      </svg>

      {plan?.colors.map((planned) => {
        const color = colors.find((c) => c.id === planned.id)
        if (!color) return null
        const pieces = planned.plates.reduce((sum, items) => sum + items.length, 0)
        const sliced = plates.sliced?.[color.id]
        return (
          <div className="plate-color" key={color.id}>
            <header>
              <span className="swatch" style={{ backgroundColor: `#${color.filament.hex}` }} />
              <strong>{color.name}</strong>
              <span className="muted">
                Load {color.filament.brand} {color.filament.type} {color.filament.name} · {planned.plates.length}{' '}
                {plural(planned.plates.length, 'plate')} · {pieces} {plural(pieces, 'piece')}
                {sliced &&
                  ` · ${duration(sliced.reduce((sum, p) => sum + p.seconds, 0))} · ` +
                    `${Math.max(1, Math.round(sliced.reduce((sum, p) => sum + p.grams, 0)))} g`}
              </span>
              {setup?.bambu && planned.plates.length > 0 && (
                <button onClick={() => plates.open(color.id)}>Open in Bambu Studio</button>
              )}
            </header>
            {planned.leftOut.map((part) => (
              <p className="warn" key={part.label}>
                Left out: {part.quantity} × {part.label}. {part.reason}
              </p>
            ))}
            <div className="plate-row">
              {planned.plates.map((items, plate) => {
                const map = drawn(color.id, plate)
                return (
                  map && (
                    <button
                      key={plate}
                      className="plate"
                      aria-label={`${color.name} plate ${plate + 1}, ${items.length} pieces`}
                      onClick={() => setEnlarged({ colorId: color.id, plate })}
                    >
                      <PlateMap {...map} />
                      <span className="muted">
                        Plate {plate + 1} · {items.length} {plural(items.length, 'piece')}
                        {sliced?.[plate] && ` · ${duration(sliced[plate].seconds)}`}
                      </span>
                    </button>
                  )
                )
              })}
            </div>
          </div>
        )
      })}

      {big && enlarged && (
        <dialog ref={dialog} className="big-plate" onClose={() => setEnlarged(null)}>
          <header>
            <h2>
              {colors.find((c) => c.id === enlarged.colorId)?.name} · plate {enlarged.plate + 1}
            </h2>
            <button onClick={() => dialog.current?.close()}>Close</button>
          </header>
          <PlateMap {...big} />
          <p className="muted">
            {big.bed.width} × {big.bed.depth} mm
          </p>
        </dialog>
      )}
    </section>
  )
}
