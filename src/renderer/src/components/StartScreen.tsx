import { useEffect, useState } from 'react'
import type { RecentProject } from '../../../shared/types'
import { describeFile } from '../describeFile'
import { plural } from '../plural'
import { BrickIcon } from './BrickIcon'

interface Props {
  busy: boolean
  onPick: () => void
  onOpen: (filePath: string) => void
}

export function StartScreen({ busy, onPick, onOpen }: Props) {
  const [recent, setRecent] = useState<RecentProject[]>([])

  useEffect(() => {
    void window.api.recentProjects().then(setRecent)
  }, [])

  return (
    <main className="start">
      <div className="dropzone">
        <BrickIcon rgb="3ddc84" />
        <h1>Open a parts list</h1>
        <p className="muted">Drop a Rebrickable CSV here</p>
        <button className="primary" onClick={onPick} disabled={busy}>
          {busy ? 'Opening…' : 'Choose file'}
        </button>
      </div>

      {recent.length > 0 && (
        <section className="recent">
          <h2>Recent</h2>
          {recent.map((entry) => {
            const { title, set } = describeFile(entry.fileName)
            return (
              <button key={entry.filePath} onClick={() => onOpen(entry.filePath)} title={entry.filePath}>
                <strong>{title}</strong>
                <span>
                  {set && `Set ${set} · `}
                  {entry.pieces} {plural(entry.pieces, 'piece')}
                </span>
              </button>
            )
          })}
        </section>
      )}
    </main>
  )
}
