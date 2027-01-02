import { useEffect, useRef, useState } from 'react'
import type { PlateExport, Progress } from '../../../shared/types'
import { errorText } from '../errorText'
import { plural } from '../plural'
import type { PlateJob } from './usePlates'

const TITLES = { idither: 'iDither export', projects: 'Bambu projects', stls: 'Plate STLs', open: 'Opening in Bambu Studio' }

export function PlateDialog({ job, onClose }: { job: PlateJob; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [result, setResult] = useState<PlateExport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = !result && !error

  useEffect(() => {
    let current = true
    const stop = window.api.onPlateProgress((next) => current && setProgress(next))
    job.done
      .then((done) => {
        if (!current) return
        if (done) setResult(done)
        else onClose()
      })
      .catch((failure) => current && setError(errorText(failure)))
    return () => {
      current = false
      stop()
    }
  }, [job, onClose])

  // Shown only once there's something to report, so the save window isn't covered
  const visible = Boolean(progress || result || error || job.kind === 'open')
  useEffect(() => {
    if (visible && !dialog.current?.open) dialog.current?.showModal()
  }, [visible])

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onCancel={(event) => {
        if (!busy) return
        event.preventDefault()
        void window.api.cancelPlates()
      }}
    >
      <header>
        <h2>{TITLES[job.kind]}</h2>
        {!busy && <button onClick={() => dialog.current?.close()}>Close</button>}
      </header>
      {busy && (
        <>
          <p role="status">
            {progress && progress.total > 1
              ? job.kind === 'idither' ? `Building plate · ${progress.done} of ${progress.total}` : `Writing color ${progress.done} of ${progress.total}`
              : 'Getting the plates ready…'}
          </p>
          <progress value={progress?.done} max={progress?.total} />
          <p>
            <button onClick={() => void window.api.cancelPlates()}>Cancel</button>
          </p>
        </>
      )}
      {result && (
        <>
          {job.kind === 'idither' ? <>
            <p>
              Open Bricks, then drag {result.plates > 1 ? 'one file at a time' : 'the 3MF'} into the page. It takes one
              plate at a time. You need an iDither account to download what it makes.
            </p>
            {!!result.plain?.length && (
              <p className="warn">
                Exported plain, because {result.plain.length > 1 ? 'these designs' : 'this design'} can't be drawn:{' '}
                {result.plain.join(', ')}
              </p>
            )}
            {result.files?.map((file, i) => (
              <div className="drag-3mf" key={file} draggable onDragStart={event => {
                event.preventDefault()
                window.api.dragIDither(file)
              }}>Drag {result.plates > 1 ? `plate ${i + 1} of ${result.plates}` : '3MF'} into iDither</div>
            ))}
            <p><a target="_blank" rel="noopener noreferrer" href={`https://idither.com/bricks?${job.printer}`}>Open Bricks in iDither ↗</a></p>
            <p className="muted">Check brim and prime tower clearance in your slicer before printing.</p>
          </> : <p>
            Saved {result.plates} {plural(result.plates, 'plate')}.
          </p>}
          <p>
            <button className="primary" onClick={() => void window.api.showInFolder(result.filePath)}>
              Show in folder
            </button>
          </p>
        </>
      )}
      {error && <p className="warn">{error}</p>}
    </dialog>
  )
}
