import { useState } from 'react'
import {
  activeProfile,
  clampGap,
  clampGrip,
  DEFAULT_PROFILE,
  nudge,
  sizes,
  TEST_BRICKS,
  updateActive,
  type FitState,
  type Problem
} from '../../../shared/fit'
import { errorText } from '../errorText'

interface Props {
  fit: FitState
  onChange: (fit: FitState) => void
  scale: number
  onScale: (scale: number) => void
}

const PROBLEMS: [Problem, string][] = [
  ['tooTight', 'Too tight'],
  ['tooLoose', 'Too loose'],
  ['squeezes', 'Squeezes side by side']
]

const mm = (value: number): string => `${value.toFixed(2)} mm`

const describe = (grip: number): string => {
  const { stud, tube } = sizes({ grip, wallGap: 0 })
  return `studs ${mm(stud)}, tubes ${mm(tube)}`
}

/** A number that's applied when you leave the box, so typing isn't interrupted. */
function Size(props: { label: string; value: number; onSet: (value: number) => void }) {
  return (
    <label className="field">
      {props.label}
      <input
        key={props.value}
        type="number"
        step="0.01"
        defaultValue={props.value}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        onBlur={(event) => {
          const value = event.currentTarget.valueAsNumber
          if (Number.isFinite(value) && value !== props.value) props.onSet(value)
        }}
      />
      mm
    </label>
  )
}

export function FitPanel({ fit, onChange, scale, onScale }: Props) {
  const profile = activeProfile(fit)
  const [saved, setSaved] = useState<{ filePath: string; bambu: boolean } | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [byHand, setByHand] = useState(false)

  const attempt = (action: Promise<unknown>): void => {
    setError(null)
    action.catch((failure) => setError(errorText(failure)))
  }

  const printTest = async (): Promise<void> => {
    const filePath = await window.api.saveTestCard()
    if (!filePath) return
    setNote(null)
    setSaved({ filePath, bambu: await window.api.hasBambuStudio() })
  }

  const pick = (label: string, grip: number): void => {
    onChange(updateActive(fit, { grip, calibrated: true }))
    setNote(`Saved ${label}: ${describe(grip)}`)
  }

  const fix = (problem: Problem): void => {
    const next = nudge(profile, problem)
    onChange(updateActive(fit, next))
    setNote(problem === 'squeezes' ? `Side gap ${mm(next.wallGap)}` : `Now ${describe(next.grip)}`)
  }

  const addProfile = (): void => {
    // The first number not already in use, so deleting one never causes a duplicate
    let number = 1
    while (fit.profiles.some((other) => other.name === `Fit Profile ${number}`)) number++
    const added = { ...DEFAULT_PROFILE, id: crypto.randomUUID(), name: `Fit Profile ${number}` }
    onChange({ profiles: [...fit.profiles, added], activeId: added.id })
  }

  const removeProfile = (): void => {
    const rest = fit.profiles.filter((other) => other.id !== profile.id)
    onChange({ profiles: rest, activeId: rest[0].id })
  }

  return (
    <section className="panel fit">
      <h2>Fit Profiles</h2>
      <div className="row">
        <select
          aria-label="Fit profile"
          value={profile.id}
          onChange={(event) => onChange({ ...fit, activeId: event.target.value })}
        >
          {fit.profiles.map((other) => (
            <option key={other.id} value={other.id}>
              {other.name}
            </option>
          ))}
        </select>
        <button onClick={addProfile}>New</button>
        {fit.profiles.length > 1 && <button onClick={removeProfile}>Delete</button>}
      </div>
      <input
        type="text"
        aria-label="Profile name"
        value={profile.name}
        onChange={(event) => onChange(updateActive(fit, { name: event.target.value }))}
      />
      <p className="muted small">
        {profile.calibrated
          ? `${describe(profile.grip)}, side gap ${mm(profile.wallGap)}`
          : 'Not calibrated'}
      </p>

      <hr />
      <button className="primary" onClick={() => attempt(printTest())}>
        Print the 3003 fit test
      </button>
      {saved && (
        <div className="row">
          {saved.bambu && (
            <button onClick={() => attempt(window.api.openInBambuStudio(saved.filePath))}>
              Open in Bambu Studio
            </button>
          )}
          <button onClick={() => attempt(window.api.showInFolder(saved.filePath))}>Show file</button>
        </div>
      )}
      <p className="small muted">
        Snap each matching pair together. Pick the one that holds upside down but still comes apart.
        C is standard size, L is looser, T is tighter.
      </p>

      <div className="results">
        <p>Best pair</p>
        <div className="row">
          {TEST_BRICKS.map(({ label, fit: { grip } }) => (
            <button
              key={label}
              className={profile.calibrated && profile.grip === grip ? 'number current' : 'number'}
              title={describe(grip)}
              onClick={() => pick(label, grip)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="row between muted small">
          <span>Looser</span>
          <span>Tighter</span>
        </div>
      </div>
      {note && (
        <p className="small" role="status">
          {note}
        </p>
      )}
      {error && <p className="warn small">{error}</p>}

      <hr />
      <p>Adjust</p>
      <div className="row">
        {PROBLEMS.map(([problem, label]) => (
          <button key={problem} onClick={() => fix(problem)}>
            {label}
          </button>
        ))}
      </div>
      <label className="switch">
        <input type="checkbox" checked={byHand} onChange={(event) => setByHand(event.target.checked)} />
        <span className="track" />
        Adjust by hand
      </label>
      {byHand && (
        <>
          <Size
            label="Tightness"
            value={profile.grip}
            onSet={(value) =>
              onChange(updateActive(fit, { grip: clampGrip(value), calibrated: true }))
            }
          />
          <p className="muted small">{describe(profile.grip)}</p>
          <Size
            label="Side gap"
            value={profile.wallGap}
            onSet={(value) => onChange(updateActive(fit, { wallGap: clampGap(value) }))}
          />
        </>
      )}

      <hr />
      <div className="row between">
        <span>Print scale</span>
        <div className="stepper">
          <button aria-label="Smaller" disabled={scale <= 50} onClick={() => onScale(scale - 5)}>
            −
          </button>
          <strong>{scale}%</strong>
          <button aria-label="Larger" disabled={scale >= 200} onClick={() => onScale(scale + 5)}>
            +
          </button>
        </div>
      </div>
    </section>
  )
}
