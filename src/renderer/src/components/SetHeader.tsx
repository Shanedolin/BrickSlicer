import type { ComponentProps, ReactNode } from 'react'
import { IDitherPlate } from './IDitherPlate'
import { setIncluded, type Selection, type summarize } from '../../../shared/project'
import type { Progress } from '../../../shared/types'
import { duration } from '../duration'
import { plural } from '../plural'
import { weight } from '../weight'
import type { Plates } from './usePlates'

interface Props {
  idither: Omit<ComponentProps<typeof IDitherPlate>, 'plates' | 'omitted'>
  title: string
  set: string | null
  totals: ReturnType<typeof summarize>
  selection: Selection
  onSelectionChange: (selection: Selection) => void
  printableKeys: string[]
  hasSpares: boolean
  scale: number
  filament: string
  /** What's being worked on, with how far along it is */
  busy: (Progress & { label: string }) | null
  /** Null until the print models are ready */
  onDownload: (() => void) | null
  plates: Plates
}

function Chip({ value, label, hint }: { value: ReactNode; label: string; hint?: string }) {
  return (
    <div className="chip" title={hint}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  )
}

export function SetHeader(props: Props) {
  const { totals, selection, onSelectionChange, printableKeys, plates } = props
  const canMake = plates.plan !== null && plates.setup?.bambu === true

  return (
    <section className="panel set-header">
      <div>
        <h1>{props.title}</h1>
        {props.set && <p className="muted">Set {props.set}</p>}
      </div>

      <div className="toolbar">
        <span>Print</span>
        <div className="segmented">
          <button
            className={selection.mode === 'all' ? 'active' : ''}
            onClick={() => onSelectionChange({ ...selection, mode: 'all' })}
          >
            All pieces
          </button>
          <button
            className={selection.mode === 'some' ? 'active' : ''}
            onClick={() => onSelectionChange({ ...selection, mode: 'some' })}
          >
            Only some
          </button>
        </div>
        {selection.mode === 'some' && (
          <>
            <button onClick={() => onSelectionChange(setIncluded(selection, printableKeys, true))}>
              Select all
            </button>
            <button onClick={() => onSelectionChange(setIncluded(selection, printableKeys, false))}>
              Clear
            </button>
          </>
        )}
        {props.hasSpares && (
          <label className="switch">
            <input
              type="checkbox"
              checked={selection.includeSpares}
              onChange={(event) =>
                onSelectionChange({ ...selection, includeSpares: event.target.checked })
              }
            />
            <span className="track" />
            Include spares
          </label>
        )}
      </div>

      <div className="chips">
        <Chip value={totals.pieces} label={plural(totals.pieces, 'piece')} />
        <Chip value={totals.uniqueParts} label={plural(totals.uniqueParts, 'unique part')} />
        <Chip value={totals.colors} label={plural(totals.colors, 'color')} />
        <Chip value={plates.plates ?? '–'} label={plural(plates.plates ?? 0, 'plate')} />
        <Chip
          value={plates.total ? weight(plates.total.grams).slice(1) : props.filament}
          label="filament"
          hint={plates.total ? "From Bambu Studio's slice" : 'Estimate'}
        />
        <Chip
          value={
            plates.total ? (
              duration(plates.total.seconds)
            ) : plates.slicing ? (
              `${plates.slicing.done} / ${plates.slicing.total}`
            ) : canMake ? (
              <button className="link" onClick={plates.slice}>
                Calculate
              </button>
            ) : (
              '–'
            )
          }
          label={plates.slicing ? 'slicing colors' : 'print time'}
        />
        <Chip value={`${props.scale}%`} label="scale" />
        <Chip value={totals.notPrintable} label="not printable" />
      </div>

      {props.busy && (
        <div className="progress" role="status">
          <progress value={props.busy.done} max={props.busy.total} />
          {props.busy.label} {props.busy.done} of {props.busy.total}
        </div>
      )}

      <div className="actions">
        <button
          className={props.onDownload ? 'primary' : ''}
          disabled={!props.onDownload}
          onClick={props.onDownload ?? undefined}
        >
          Download STL files
        </button>
        <button
          disabled={!canMake}
          onClick={() => document.getElementById('plates')?.scrollIntoView({ behavior: 'smooth' })}
        >
          Open in Bambu Studio
        </button>
        <button disabled={!canMake} onClick={() => plates.save('projects')}>
          Download Bambu projects
        </button>
        <IDitherPlate {...props.idither} plates={plates} omitted={totals.notPrintable} />
      </div>

      <div className="toolbar">
        <label className="field">
          Printer
          <select
            value={plates.settings?.printer ?? ''}
            onChange={(event) => plates.change({ printer: event.target.value })}
          >
            {plates.setup?.printers.map((printer) => (
              <option key={printer.name} value={printer.name}>
                {printer.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  )
}
