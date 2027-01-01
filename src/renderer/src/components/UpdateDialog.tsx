import { useEffect, useRef, useState } from 'react'
import type { DownloadProgress } from '../../../shared/types'
import { errorText } from '../errorText'

type State = 'ready' | 'running' | 'done' | 'cancelled' | 'failed'

const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(0)} MB`

interface Props {
  onClose: () => void
  onUpdated: () => void
}

export function UpdateDialog({ onClose, onUpdated }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [state, setState] = useState<State>('ready')
  const [progress, setProgress] = useState<DownloadProgress | null>(null)
  const [updated, setUpdated] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => dialog.current?.showModal(), [])
  useEffect(() => {
    void window.api.libraryInfo().then((info) => setUpdated(info.updated))
  }, [state])

  const start = (): void => {
    setState('running')
    setProgress(null)
    setError(null)
    const stop = window.api.onUpdateProgress(setProgress)
    window.api
      .updateLibrary()
      .then((finished) => {
        setState(finished ? 'done' : 'cancelled')
        if (finished) onUpdated()
      })
      .catch((failure) => {
        setError(errorText(failure))
        setState('failed')
      })
      .finally(stop)
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      // Escape cancels the download rather than hiding it
      onCancel={(event) => {
        if (state !== 'running') return
        event.preventDefault()
        void window.api.cancelUpdate()
      }}
    >
      <header>
        <h2>Update library</h2>
        {state !== 'running' && <button onClick={() => dialog.current?.close()}>Close</button>}
      </header>
      <p className="muted">
        About 225 MB.
        {updated && ` Current library: ${new Date(updated).toLocaleDateString()}.`}
      </p>

      {state === 'running' && (
        <>
          <p role="status">
            {progress
              ? `${progress.file} (${progress.index + 1} of ${progress.count}): ${megabytes(progress.received)}${
                  progress.total ? ` of ${megabytes(progress.total)}` : ''
                }`
              : 'Starting…'}
          </p>
          <progress
            value={progress?.total ? Math.min(progress.received, progress.total) : undefined}
            max={progress?.total || undefined}
          />
          <p>
            <button onClick={() => void window.api.cancelUpdate()}>Cancel</button>
          </p>
        </>
      )}
      {state === 'done' && <p>Updated.</p>}
      {state === 'cancelled' && <p>Cancelled.</p>}
      {error && <p className="warn">{error}</p>}
      {state !== 'running' && (
        <p>
          <button className="primary" onClick={start}>
            {state === 'ready' ? 'Download the update' : 'Download again'}
          </button>
        </p>
      )}
    </dialog>
  )
}
