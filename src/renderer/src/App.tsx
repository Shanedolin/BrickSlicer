import { useCallback, useEffect, useState, type DragEvent } from 'react'
import type { OpenResult, Project } from '../../shared/types'
import { AboutDialog } from './components/AboutDialog'
import { BrickIcon } from './components/BrickIcon'
import { StartScreen } from './components/StartScreen'
import { UpdateDialog } from './components/UpdateDialog'
import { Workspace } from './components/Workspace'
import { clearMeshes } from './three/meshCache'
import { clearThumbnails } from './three/thumbnails'

const hasFiles = (event: DragEvent): boolean => event.dataTransfer.types.includes('Files')

export function App() {
  const [project, setProject] = useState<Project | null>(null)
  const [opened, setOpened] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [theme, setTheme] = useState(() => localStorage.getItem('theme') ?? 'dark')
  const [dialog, setDialog] = useState<'update' | 'about' | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])

  const open = useCallback(async (request: () => Promise<OpenResult | null>) => {
    setBusy(true)
    try {
      const result = await request()
      if (!result) return
      if (result.ok) {
        setProject(result.project)
        setOpened((count) => count + 1)
        setError(null)
        window.scrollTo(0, 0)
      } else {
        setError(result.error)
      }
    } catch (failure) {
      setError(`Something went wrong while opening the file. ${String(failure)}`)
    } finally {
      setBusy(false)
    }
  }, [])

  const pick = (): Promise<void> => open(() => window.api.pickFile())

  /** Reads the open file again, after something that changes how parts are matched. */
  const reload = (): void => {
    clearMeshes()
    clearThumbnails()
    if (project) void open(() => window.api.openFile(project.filePath))
  }

  const drop = (event: DragEvent): void => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files[0]
    if (file) void open(() => window.api.openDropped(file))
  }

  return (
    <div
      className="app"
      onDragOver={(event) => {
        if (!hasFiles(event)) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={drop}
    >
      <header className="topbar">
        <button className="brand" onClick={() => setProject(null)} title="Back to start">
          <BrickIcon rgb="3ddc84" />
          BrickSlicer
        </button>

        <div className="topbar-actions">
          {project && (
            <button onClick={pick} disabled={busy}>
              Open CSV
            </button>
          )}
          <button onClick={() => setDialog('update')}>Update library</button>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <button onClick={() => setDialog('about')}>About</button>
        </div>
      </header>

      {error && (
        <div className="error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      )}

      {project ? (
        <Workspace key={opened} project={project} onUpdateLibrary={() => setDialog('update')} />
      ) : (
        <StartScreen
          busy={busy}
          onPick={pick}
          onOpen={(path) => open(() => window.api.openFile(path))}
        />
      )}

      {dialog === 'update' && <UpdateDialog onClose={() => setDialog(null)} onUpdated={reload} />}
      {dialog === 'about' && <AboutDialog onClose={() => setDialog(null)} />}
      {dragging && <div className="drop-overlay">Drop to open</div>}
    </div>
  )
}
