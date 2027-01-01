import { useEffect, useRef, useState } from 'react'
import type { FitProfile } from '../../../shared/fit'
import type { ExportRequest, ExportResult, Progress } from '../../../shared/types'
import { errorText } from '../errorText'
import { plural } from '../plural'

export type Export = Promise<ExportResult | null>

/** Starts an export. Kept out of an effect so the save window only opens once. */
export function startExport(request: ExportRequest): Export {
  return window.api.exportStl(request)
}

interface Props {
  running: Export
  fit: FitProfile
  onClose: () => void
}

export function ExportDialog({ running, fit, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [result, setResult] = useState<ExportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = !result && !error

  useEffect(() => {
    let current = true
    const stop = window.api.onExportProgress(setProgress)
    running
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
  }, [running, onClose])

  // Shown only once there's something to report, so the save window isn't covered
  const visible = Boolean(progress || result || error)
  useEffect(() => {
    if (visible) dialog.current?.showModal()
  }, [visible])

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onCancel={(event) => {
        if (!busy) return
        event.preventDefault()
        void window.api.cancelExport()
      }}
    >
      <header>
        <h2>STL files</h2>
        {!busy && <button onClick={() => dialog.current?.close()}>Close</button>}
      </header>
      {busy && progress && (
        <>
          <p role="status">
            Writing {progress.done} of {progress.total}
          </p>
          <progress value={progress.done} max={progress.total} />
          <p>
            <button onClick={() => void window.api.cancelExport()}>Cancel</button>
          </p>
        </>
      )}
      {result && (
        <>
          <p>
            Saved {result.files} STL {plural(result.files, 'file')}.
          </p>
          {result.failed > 0 && (
            <p className="warn">
              {result.failed} couldn't be made. See report.txt in the zip.
            </p>
          )}
          <p className="muted">
            {fit.calibrated ? `Fit: ${fit.name}` : 'Fit not calibrated'}
          </p>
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
