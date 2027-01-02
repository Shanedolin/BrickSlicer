import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { activeProfile, DEFAULT_STATE, type FitState } from '../../../shared/fit'
import { filamentFor } from '../../../shared/filament'
import {
  printCount,
  SELECT_ALL,
  setIncluded,
  summarize,
  type Selection
} from '../../../shared/project'
import type {
  ColorInfo,
  Filament,
  FilamentSettings,
  PartLine,
  PlateColor,
  PrintCheck,
  Progress,
  Project,
  Resolution
} from '../../../shared/types'
import { describeFile } from '../describeFile'
import { errorText } from '../errorText'
import { PLA_DENSITY, weight } from '../weight'
import { designFor } from '../../../shared/ldraw/design'
import { Checklist } from './Checklist'
import { ColorMixing } from './ColorMixing'
import { ExportDialog, startExport, type Export } from './ExportDialog'
import { FitSection } from './FitSection'
import { PlateDialog } from './PlateDialog'
import { PlatesSection } from './PlatesSection'
import { SetHeader } from './SetHeader'
import { TraysSection } from './TraysSection'
import { usePlates } from './usePlates'

const NO_MODEL = 'No model found in LDraw. Enter a number to choose one.'
const NO_SETTINGS: FilamentSettings = { picks: {}, owned: [] }

/** One set on one page: summary, fit with the 3D viewer, then the color trays. */
export function Workspace({
  project,
  onUpdateLibrary
}: {
  project: Project
  onUpdateLibrary: () => void
}) {
  const [selection, setSelection] = useState<Selection>(SELECT_ALL)
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({})
  const [images, setImages] = useState<Record<string, string>>({})
  const [progress, setProgress] = useState<Progress | null>(null)
  const [matchError, setMatchError] = useState<string | null>(null)
  const [viewingKey, setViewingKey] = useState<string>()
  const [scale, setScale] = useState(100)
  const [viewerHidden, setViewerHidden] = useState(false)
  const [filaments, setFilaments] = useState<Filament[]>([])
  const [settings, setSettings] = useState<FilamentSettings>(NO_SETTINGS)
  const [filamentError, setFilamentError] = useState<string | null>(null)
  const [checks, setChecks] = useState<Record<string, PrintCheck>>({})
  const [checking, setChecking] = useState<Progress | null>(null)
  const [exporting, setExporting] = useState<Export | null>(null)
  const [fit, setFit] = useState<FitState>(DEFAULT_STATE)
  const [turns, setTurns] = useState(0)
  const closeExport = useCallback(() => setExporting(null), [])
  const viewer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const parts = [
      ...new Set(project.lines.filter((line) => !line.notPrintable).map((line) => line.part))
    ]
    let active = true
    setProgress({ done: 0, total: parts.length })
    // Progress messages can arrive after the answer, so they're ignored once it's in
    const stop = window.api.onResolveProgress((next) => active && setProgress(next))
    window.api
      .resolveParts(parts)
      .then((result) => {
        if (!active) return
        setResolutions(Object.fromEntries(result.resolutions.map((r) => [r.part, r])))
        setImages(result.images)
      })
      .catch((error) => {
        if (active) setMatchError(`Couldn't look up the 3D models. ${errorText(error)}`)
      })
      .finally(() => {
        if (!active) return
        active = false
        setProgress(null)
      })
    return () => {
      active = false
      stop()
    }
  }, [project])

  useEffect(() => {
    window.api
      .filaments()
      .then((result) => {
        setFilaments(result.filaments)
        setSettings(result.settings)
      })
      .catch((error) => setFilamentError(errorText(error)))
  }, [])

  useEffect(() => {
    window.api
      .fitState()
      .then(setFit)
      .catch((error) => setMatchError(errorText(error)))
  }, [])

  const saveFit = (next: FitState): void => {
    setFit(next)
    window.api.saveFitState(next).catch((error) => setMatchError(errorText(error)))
  }

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setViewerHidden(!entry.isIntersecting))
    observer.observe(viewer.current!)
    return () => observer.disconnect()
  }, [])

  // Parts with no model anywhere move to "Not printable" rather than vanishing
  const lines = useMemo(
    () =>
      project.lines.map((line) => {
        const resolution = resolutions[line.part]
        return !line.notPrintable && resolution && !resolution.match
          ? { ...line, notPrintable: NO_MODEL }
          : line
      }),
    [project, resolutions]
  )

  const colorMap = useMemo(
    () => new Map(project.colors.map((color) => [color.id, color])),
    [project]
  )
  const colorOf = useMemo(() => {
    const unknown = new Map<number, ColorInfo>()
    return (id: number): ColorInfo => {
      const color = colorMap.get(id) ?? unknown.get(id)
      if (color) return color
      const fallback = { id, name: `Color ${id}`, rgb: '808080', isTrans: false }
      unknown.set(id, fallback)
      return fallback
    }
  }, [colorMap])

  const printable = lines.filter((line) => !line.notPrintable)
  const viewing =
    printable.find((line) => line.key === viewingKey) ??
    printable.find((line) => line.part === '3003') ??
    printable[0]

  // Once models are matched, turn each into a printable solid in the background
  const ldrawIds = useMemo(
    () => [...new Set(Object.values(resolutions).flatMap((r) => r.match?.ldrawId ?? []))],
    [resolutions]
  )
  useEffect(() => {
    const waiting = ldrawIds.filter((id) => !checks[id])
    if (waiting.length === 0) return
    let active = true
    setChecking({ done: 0, total: waiting.length })
    const stop = window.api.onCheckProgress((next) => active && setChecking(next))
    window.api
      .checkParts(waiting)
      .then((results) => {
        if (!active) return
        active = false
        setChecking(null)
        setChecks((current) => ({
          ...current,
          ...Object.fromEntries(results.map((result) => [result.ldrawId, result]))
        }))
      })
      .catch((error) => {
        if (!active) return
        active = false
        setChecking(null)
        setMatchError(`Couldn't build the print models. ${errorText(error)}`)
      })
    return () => {
      active = false
      stop()
    }
  }, [ldrawIds, checks])

  const gramsOf = (line: PartLine): number => {
    const volume = checks[resolutions[line.part]?.match?.ldrawId ?? '']?.volume ?? 0
    return volume * PLA_DENSITY * (scale / 100) ** 3 * printCount(line, selection)
  }
  const totalGrams = printable.reduce((sum, line) => sum + gramsOf(line), 0)
  const ready = ldrawIds.length > 0 && ldrawIds.every((id) => checks[id])

  const download = (): void => {
    const items = printable.flatMap((line) => {
      const match = resolutions[line.part]?.match
      const quantity = printCount(line, selection)
      if (!match || quantity === 0) return []
      return {
        part: line.part,
        name: line.name ?? '',
        colorName: colorOf(line.colorId).name,
        quantity,
        ldrawId: match.ldrawId,
        printed: line.printed,
        unofficial: match.unofficial,
        substitute:
          match.kind === 'exact'
            ? null
            : match.kind === 'custom'
              ? 'your own STL'
              : `LDraw ${match.ldrawId}`
      }
    })
    const notPrintable = lines.flatMap((line) =>
      line.notPrintable
        ? { part: line.part, name: line.name ?? '', quantity: line.quantity, reason: line.notPrintable }
        : []
    )
    setExporting(startExport({ title, scale, fit: activeProfile(fit), items, notPrintable }))
  }

  const choose = async (part: string, ldrawId: string | null): Promise<void> => {
    const resolution = await window.api.choosePart(part, ldrawId)
    setResolutions((current) => ({ ...current, [part]: resolution }))
  }

  const importStl = async (part: string): Promise<void> => {
    const resolution = await window.api.importStl(part)
    if (resolution) setResolutions((current) => ({ ...current, [part]: resolution }))
  }

  const saveSettings = (next: FilamentSettings): void => {
    setSettings(next)
    window.api.saveFilaments(next).catch((error) => setFilamentError(errorText(error)))
  }

  const { title, set } = describeFile(project.fileName)

  // What goes on the plates: each color with the filament to load for it
  const plateColors = project.colors.flatMap((color): PlateColor[] => {
    const items = printable.flatMap((line) => {
      const match = resolutions[line.part]?.match
      const quantity = printCount(line, selection)
      if (line.colorId !== color.id || !match || quantity === 0) return []
      return { ldrawId: match.ldrawId, artworkId: designFor(line, resolutions[line.part]), label: `${line.part} ${line.name ?? ''}`.trim(), quantity }
    })
    if (items.length === 0) return []
    const { filament } = filamentFor(color, filaments, settings)
    const { brand, name, type, hex } = filament ?? {
      brand: 'Bambu',
      name: color.name,
      type: 'PLA Basic',
      hex: color.rgb
    }
    return [{ id: color.id, name: color.name, rgb: color.rgb, filament: { brand, name, type, hex }, items }]
  })
  const plates = usePlates({ title, scale, fit: activeProfile(fit), colors: plateColors, ready, turns })

  return (
    <main className="workspace">
      <SetHeader
        title={title}
        set={set}
        totals={summarize(lines, selection)}
        selection={selection}
        onSelectionChange={setSelection}
        printableKeys={printable.map((line) => line.key)}
        hasSpares={project.lines.some((line) => line.spares > 0)}
        scale={scale}
        filament={ready ? weight(totalGrams) : '–'}
        busy={
          progress
            ? { ...progress, label: 'Finding models…' }
            : checking && { ...checking, label: 'Building print models…' }
        }
        onDownload={ready && totalGrams > 0 ? download : null}
        plates={plates}
      />

      {matchError && (
        <p className="problems" role="alert">
          {matchError}
        </p>
      )}

      <FitSection
        ref={viewer}
        line={viewing}
        color={colorOf(viewing?.colorId ?? 0)}
        resolution={viewing && resolutions[viewing.part]}
        check={checks[(viewing && resolutions[viewing.part]?.match?.ldrawId) ?? '']}
        fit={fit}
        onFit={saveFit}
        scale={scale}
        onScale={setScale}
        onTurned={() => setTurns((count) => count + 1)}
        onChoose={choose}
        onImport={importStl}
      />

      <TraysSection
        project={project}
        lines={lines}
        colorOf={colorOf}
        resolutions={resolutions}
        checks={checks}
        gramsOf={gramsOf}
        images={images}
        selection={selection}
        viewingKey={viewing?.key}
        filaments={filaments}
        settings={settings}
        filamentError={filamentError}
        onSaveSettings={saveSettings}
        onView={setViewingKey}
        onToggle={(keys, include) => setSelection(setIncluded(selection, keys, include))}
        onChoose={choose}
        onImport={importStl}
        onUpdateLibrary={onUpdateLibrary}
      />

      <PlatesSection plates={plates} colors={plateColors} />
      <ColorMixing
        colors={plateColors}
        plates={plates}
        ready={ready}
        unresolved={printable
          .filter((line) => line.printed && printCount(line, selection) && !designFor(line, resolutions[line.part]))
          .map((line) => line.part)}
        omitted={summarize(lines, selection).notPrintable}
      />
      {plates.job && <PlateDialog key={plates.job.id} job={plates.job} onClose={plates.close} />}

      {viewerHidden && viewingKey && viewing && (
        <button
          className="show-viewer primary"
          onClick={() => viewer.current!.scrollIntoView({ behavior: 'smooth' })}
        >
          View {viewing.part} in 3D
        </button>
      )}

      <Checklist
        title={title}
        colors={project.colors}
        lines={lines}
        selection={selection}
        filaments={filaments}
        settings={settings}
      />

      {exporting && (
        <ExportDialog running={exporting} fit={activeProfile(fit)} onClose={closeExport} />
      )}
    </main>
  )
}
