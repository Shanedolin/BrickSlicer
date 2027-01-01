import { useEffect, useState, type Ref } from 'react'
import { activeProfile, type FitState } from '../../../shared/fit'
import type { ColorInfo, PartLine, PartMesh, PrintCheck, Resolution } from '../../../shared/types'
import { errorText } from '../errorText'
import { loadMesh } from '../three/meshCache'
import { ZONE_STYLES } from '../three/partObject'
import { FitPanel } from './FitPanel'
import { PartPicker } from './PartPicker'
import { usePrintModel } from './usePrintModel'
import { Viewer } from './Viewer'

type Mode = 'zones' | 'color' | 'print'

const MODES: [Mode, string][] = [
  ['zones', 'Fit zones'],
  ['color', 'Part color'],
  ['print', 'Print preview']
]

interface Props {
  ref: Ref<HTMLDivElement>
  line: PartLine | undefined
  color: ColorInfo
  resolution: Resolution | undefined
  check: PrintCheck | undefined
  fit: FitState
  onFit: (fit: FitState) => void
  scale: number
  onScale: (scale: number) => void
  onTurned: () => void
  onChoose: (part: string, ldrawId: string | null) => Promise<void>
  onImport: (part: string) => Promise<void>
}

const MATCH_NOTES: Record<string, string> = {
  moved: 'renumbered in LDraw',
  listed: 'listed under this number',
  printed: 'plain version of the printed part',
  mold: 'a different mold',
  alternate: 'an alternate part',
  chosen: 'your choice'
}

export function FitSection({
  ref,
  line,
  color,
  resolution,
  check,
  fit,
  onFit,
  scale,
  onScale,
  onTurned,
  onChoose,
  onImport
}: Props) {
  const [mode, setMode] = useState<Mode>('zones')
  const [underside, setUnderside] = useState(false)
  const [changing, setChanging] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<{ id: string; mesh?: PartMesh; error?: string }>()

  const match = resolution?.match
  const ldrawId = match?.ldrawId
  const print = usePrintModel(ldrawId, mode === 'print', activeProfile(fit), onTurned)

  useEffect(() => {
    if (!ldrawId) return
    let current = true
    loadMesh(ldrawId)
      .then((mesh) => current && setLoaded({ id: ldrawId, mesh }))
      .catch((error) => current && setLoaded({ id: ldrawId, error: errorText(error) }))
    return () => {
      current = false
    }
  }, [ldrawId])

  const shown = mode === 'print' ? print.model : loaded && loaded.id === ldrawId ? loaded : undefined
  const size = shown?.mesh?.size.map((mm) => ((mm * scale) / 100).toFixed(1)).join(' × ')

  return (
    <div className="fit-section" ref={ref}>
      <FitPanel fit={fit} onChange={onFit} scale={scale} onScale={onScale} />

      <section className="panel viewer">
        <header>
          <h2>
            {line ? `${line.part} ${line.name ?? ''}` : 'Pick a piece below'}
          </h2>
          {line && (
            <span className="muted">
              {color.name}, ×{line.quantity}
            </span>
          )}
          <div className="segmented">
            {MODES.map(([value, label]) => (
              <button key={value} className={mode === value ? 'active' : ''} onClick={() => setMode(value)}>
                {label}
              </button>
            ))}
          </div>
          <button aria-pressed={underside} onClick={() => setUnderside(!underside)}>
            {underside ? 'Show top' : 'Show underside'}
          </button>
        </header>

        {line && match && (
          <div className="model-line">
            <span className="muted">
              {match.kind === 'custom'
                ? "Model: your STL (fit settings won't change it)"
                : `Model: LDraw ${match.ldrawId}`}
              {MATCH_NOTES[match.kind] && ` (${MATCH_NOTES[match.kind]})`}
            </span>
            {match.unofficial && (
              <span className="badge" title="From the unofficial library, not yet reviewed">
                Unofficial
              </span>
            )}
            <button onClick={() => setChanging(changing === line.key ? null : line.key)}>
              {changing === line.key ? 'Close' : 'Change model'}
            </button>
          </div>
        )}
        {line && changing === line.key && (
          <PartPicker
            part={line.part}
            resolution={resolution}
            color={color}
            onChoose={onChoose}
            onImport={onImport}
          />
        )}

        {mode === 'print' && ldrawId && (
          <div className="model-line">
            {check?.error && <span className="warn">Can't print this one: {check.error}</span>}
            <span className="muted">Rotate:</span>
            <button onClick={() => print.turn('x')}>Tip</button>
            <button onClick={() => print.turn('y')}>Roll</button>
            <button onClick={() => print.turn('z')}>Turn</button>
            <button onClick={() => print.turn('auto')}>Auto</button>
          </div>
        )}

        <div className="stage">
          {shown?.mesh ? (
            <Viewer
              mesh={shown.mesh}
              color={color}
              zones={mode === 'zones'}
              underside={underside}
              bed={mode === 'print'}
            />
          ) : (
            <p className="muted">
              {shown?.error ?? (line ? (mode === 'print' ? 'Building the solid…' : 'Loading the model…') : '')}
            </p>
          )}
        </div>

        <footer>
          {mode === 'zones' && (
            <span className="legend">
              {ZONE_STYLES.map((style) => (
                <span key={style.zone}>
                  <i style={{ backgroundColor: style.color }} />
                  {style.label}
                </span>
              ))}
            </span>
          )}
          {size && (
            <strong title={mode === 'print' ? 'As it will print' : "LDraw's size, before fit"}>
              {size} mm
            </strong>
          )}
        </footer>
      </section>
    </div>
  )
}
