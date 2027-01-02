import { useState } from 'react'
import type { Selection } from '../../../shared/project'
import type {
  ColorInfo,
  Filament,
  FilamentSettings,
  PartLine,
  PrintCheck,
  Project,
  Resolution
} from '../../../shared/types'
import { plural } from '../plural'
import { weight } from '../weight'
import { CheckThese } from './CheckThese'
import { ColorTray } from './ColorTray'
import { FilamentDialog } from './FilamentDialog'
import { FilamentSelect } from './FilamentSelect'
import { PartPicker } from './PartPicker'

const FILTERS = {
  all: 'All parts',
  printed: 'Printed designs (print plain)',
  notPrintable: 'Not printable'
}

type Filter = keyof typeof FILTERS

interface Props {
  project: Project
  lines: PartLine[]
  colorOf: (id: number) => ColorInfo
  resolutions: Record<string, Resolution>
  checks: Record<string, PrintCheck>
  /** Filament grams needed to print a line as currently selected */
  gramsOf: (line: PartLine) => number
  images: Record<string, string>
  selection: Selection
  viewingKey: string | undefined
  filaments: Filament[]
  settings: FilamentSettings
  filamentError: string | null
  onSaveSettings: (settings: FilamentSettings) => void
  onView: (key: string) => void
  onToggle: (keys: string[], include: boolean) => void
  onChoose: (part: string, ldrawId: string | null) => Promise<void>
  onImport: (part: string) => Promise<void>
  onUpdateLibrary: () => void
}

/** Which trays are folded away, remembered for each file. */
function useCollapsed(filePath: string) {
  const key = `collapsed:${filePath}`
  const [collapsed, setCollapsed] = useState(
    () => new Set<number>(JSON.parse(localStorage.getItem(key) ?? '[]') as number[])
  )
  const change = (next: Set<number>): void => {
    localStorage.setItem(key, JSON.stringify([...next]))
    setCollapsed(next)
  }
  return [collapsed, change] as const
}

export function TraysSection(props: Props) {
  const { project, lines, colorOf, resolutions, filaments, settings } = props
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [editingOwned, setEditingOwned] = useState(false)
  const [collapsed, setCollapsed] = useCollapsed(project.filePath)

  const printable = lines.filter((line) => !line.notPrintable)
  const query = search.trim().toLowerCase()
  const matches = (line: PartLine): boolean =>
    !query ||
    line.part.toLowerCase().includes(query) ||
    (line.name?.toLowerCase().includes(query) ?? false) ||
    colorOf(line.colorId).name.toLowerCase().includes(query)

  const trays = project.colors
    .map((color) => {
      const all = printable.filter((line) => line.colorId === color.id)
      const shown =
        filter === 'notPrintable'
          ? []
          : all.filter((line) => matches(line) && (filter !== 'printed' || line.printed))
      return { color, all, shown }
    })
    .filter((tray) => tray.shown.length > 0)

  const notPrintable =
    filter === 'printed' ? [] : lines.filter((line) => line.notPrintable && matches(line))

  // Doubtful matches, plus anything already chosen so it can be changed back
  const toCheck = [...new Map(printable.map((line) => [line.part, line])).values()]
    .filter((line) => {
      const resolution = resolutions[line.part]
      return (
        resolution?.needsCheck ||
        resolution?.match?.kind === 'chosen' ||
        resolution?.match?.kind === 'custom'
      )
    })
    .map((line) => ({ line, color: colorOf(line.colorId), resolution: resolutions[line.part] }))

  const setTray = (id: number, fold: boolean): void => {
    const next = new Set(collapsed)
    if (fold) next.add(id)
    else next.delete(id)
    setCollapsed(next)
  }
  const allCollapsed = project.colors.every((color) => collapsed.has(color.id))

  const jumpTo = (id: number): void => {
    setTray(id, false)
    document.getElementById(`color-${id}`)?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="trays-section">
      <div className="section-title">
        <h2>Color trays</h2>
        {props.filamentError && <p className="warn">{props.filamentError}</p>}
      </div>

      <div className="toolbar">
        <input
          type="search"
          placeholder="Search part number, name or color"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
          {Object.entries(FILTERS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <button onClick={() => setEditingOwned(true)}>My filaments</button>
        <button onClick={() => window.print()}>Print checklist</button>
        <button
          onClick={() =>
            setCollapsed(new Set(allCollapsed ? [] : project.colors.map((color) => color.id)))
          }
        >
          {allCollapsed ? 'Expand all' : 'Collapse all'}
        </button>
      </div>

      {project.issues.length > 0 && (
        <section className="problems" role="alert">
          <h2>
            {project.issues.length} {plural(project.issues.length, 'row')} in the file couldn't be read
          </h2>
          <ul>
            {project.issues.map((issue) => (
              <li key={issue.line}>
                Line {issue.line}: {issue.reason} <code>{issue.text}</code>
              </li>
            ))}
          </ul>
        </section>
      )}

      {toCheck.length > 0 && (
        <CheckThese
          items={toCheck}
          images={props.images}
          onChoose={props.onChoose}
          onImport={props.onImport}
        />
      )}

      {filter !== 'notPrintable' && (
        <nav className="swatches" aria-label="Jump to color">
          {trays.map(({ color }) => (
            <button
              key={color.id}
              className={color.isTrans ? 'trans' : undefined}
              title={color.name}
              aria-label={color.name}
              style={{ backgroundColor: `#${color.rgb}` }}
              onClick={() => jumpTo(color.id)}
            />
          ))}
        </nav>
      )}

      {trays.map(({ color, all, shown }) => {
        const grams = all.reduce((sum, line) => sum + props.gramsOf(line), 0)
        return (
          <ColorTray
            key={color.id}
            color={color}
            lines={all}
            shown={shown}
            resolutions={resolutions}
            checks={props.checks}
            weight={grams > 0 ? weight(grams) : null}
            selection={props.selection}
            viewingKey={props.viewingKey}
            // A search opens folded trays so its results can be seen
            collapsed={collapsed.has(color.id) && !query}
            onCollapse={() => setTray(color.id, !collapsed.has(color.id))}
            comparison={
              <FilamentSelect
                color={color}
                filaments={filaments}
                settings={settings}
                onSave={props.onSaveSettings}
              />
            }
            onView={props.onView}
            onToggle={props.onToggle}
          />
        )
      })}

      {notPrintable.length > 0 && (
        <section className="tray unprintable">
          <header>
            <h2>Not printable</h2>
          </header>
          <table>
            <thead>
              <tr>
                <th>Part</th>
                <th>Name</th>
                <th>Qty</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {notPrintable.map((line) => (
                <tr key={line.key}>
                  <td>{line.part}</td>
                  <td>{line.name ?? 'Name not found'}</td>
                  <td>{line.quantity}</td>
                  <td>
                    {line.notPrintable}
                    {resolutions[line.part] && !resolutions[line.part].match && (
                      <>
                        <button onClick={props.onUpdateLibrary}>Update library and try again</button>
                        <PartPicker
                          part={line.part}
                          resolution={resolutions[line.part]}
                          color={colorOf(line.colorId)}
                          onChoose={props.onChoose}
                          onImport={props.onImport}
                        />
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {trays.length === 0 && notPrintable.length === 0 && (
        <p className="muted">Nothing matches that search.</p>
      )}

      {editingOwned && (
        <FilamentDialog
          filaments={filaments}
          settings={settings}
          onSave={props.onSaveSettings}
          onClose={() => setEditingOwned(false)}
        />
      )}
    </div>
  )
}
