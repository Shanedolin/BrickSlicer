import { useCallback, useEffect, useState } from 'react'
import type {
  PlateColor,
  PlateEstimates,
  PlateExport,
  PlatePlan,
  PlateRequest,
  PlateSettings,
  PlateSetup,
  Progress
} from '../../../shared/types'
import type { Fit } from '../../../shared/fit'
import type { IDitherPrinter } from '../../../shared/iditherBeds'
import { DEFAULT_SPACING } from '../../../shared/plates'
import { errorText } from '../errorText'

/** A save or open in progress */
export interface PlateJob {
  /** Tells one job's dialog from the next */
  id: number
  kind: 'projects' | 'stls' | 'open' | 'idither'
  printer?: IDitherPrinter
  done: Promise<PlateExport | null | void>
}

let jobs = 0

interface Input {
  title: string
  scale: number
  fit: Fit
  colors: PlateColor[]
  /** False while print models are still being built */
  ready: boolean
  /** Changes when a part is turned, which changes what fits */
  turns: number
}

/** The build plate settings, the arrangement they give, and the things to do with it. */
export function usePlates({ title, scale, fit, colors, ready, turns }: Input) {
  const [setup, setSetup] = useState<PlateSetup | null>(null)
  const [settings, setSettings] = useState<PlateSettings | null>(null)
  const [plan, setPlan] = useState<PlatePlan | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [job, setJob] = useState<PlateJob | null>(null)

  useEffect(() => {
    window.api
      .plateSetup()
      .then((result) => {
        setSetup(result)
        setSettings(result.settings)
      })
      .catch((failure) => setError(errorText(failure)))
  }, [])

  const request = (only = colors): PlateRequest => ({
    ...settings!,
    title,
    scale,
    fit,
    colors: only
  })

  // Filament and fit don't move anything, so they don't call for a new arrangement
  const layout = JSON.stringify([
    colors.map((color) => [color.id, color.items]),
    scale,
    settings?.printer,
    settings?.spacing,
    turns
  ])
  const planning = ready && settings !== null && colors.length > 0

  useEffect(() => {
    if (!planning) return setPlan(null)
    let current = true
    window.api
      .planPlates(request())
      .then((result) => {
        if (!current) return
        setPlan(result)
        setError(null)
      })
      .catch((failure) => current && setError(`Couldn't arrange the plates. ${errorText(failure)}`))
    return () => {
      current = false
    }
  }, [layout, planning])

  const change = (patch: Partial<PlateSettings>): void => {
    const next = { ...settings!, ...patch }
    setSettings(next)
    window.api.savePlateSettings(next).catch((failure) => setError(errorText(failure)))
  }

  // Started from the click, not an effect, so a save window only opens once
  const save = (kind: 'projects' | 'stls'): void =>
    setJob({
      id: ++jobs,
      kind,
      done: kind === 'projects' ? window.api.saveProjects(request()) : window.api.savePlateStls(request())
    })
  // This path is independent of Bambu Studio, even if its profile reader failed.
  const saveIDither = (printer: IDitherPrinter, designs: boolean): void => {
    const source = designs ? colors : colors.map(color => ({
      ...color, items: color.items.map(({ artworkId: _artwork, ...item }) => item)
    }))
    const plate = { title, scale, fit, colors: source, printer, bedType: '', spacing: settings?.spacing ?? DEFAULT_SPACING }
    setJob({ id: ++jobs, kind: 'idither', printer, done: window.api.saveIDither(plate, printer) })
  }
  // With no color, every color goes into one project
  const open = (colorId?: number): void =>
    setJob({
      id: ++jobs,
      kind: 'open',
      done:
        colorId === undefined
          ? window.api.openPlates(request(), true)
          : window.api.openPlates(request(colors.filter((c) => c.id === colorId)))
    })
  const close = useCallback(() => setJob(null), [])

  // Figures from a slice only count while nothing that would change them has changed
  const sliceKey = JSON.stringify([
    layout,
    fit.grip,
    fit.wallGap,
    settings?.bedType,
    colors.map((color) => color.filament)
  ])
  const [estimate, setEstimate] = useState<{ key: string; colors: PlateEstimates } | null>(null)
  const [slicing, setSlicing] = useState<(Progress & { key: string }) | null>(null)

  useEffect(() => {
    if (slicing && slicing.key !== sliceKey) void window.api.cancelEstimate()
  }, [sliceKey, slicing])

  const slice = (): void => {
    const key = sliceKey
    let running = true
    setSlicing({ key, done: 0, total: colors.length })
    const stop = window.api.onEstimateProgress(
      (next) => running && setSlicing({ ...next, key })
    )
    window.api
      .estimatePlates(request())
      .then((result) => result && setEstimate({ key, colors: result }))
      .catch((failure) => setError(errorText(failure)))
      .finally(() => {
        running = false
        stop()
        setSlicing(null)
      })
  }

  const sliced = estimate?.key === sliceKey ? estimate.colors : null
  const all = sliced ? Object.values(sliced).flat() : null

  return {
    setup,
    settings,
    change,
    plan,
    error,
    job,
    close,
    save,
    saveIDither,
    open,
    slice,
    slicing,
    /** Bambu Studio's figures, or null until asked for */
    sliced,
    total: all && {
      seconds: all.reduce((sum, plate) => sum + plate.seconds, 0),
      grams: all.reduce((sum, plate) => sum + plate.grams, 0)
    },
    plates: plan ? plan.colors.reduce((sum, color) => sum + color.plates.length, 0) : null
  }
}

export type Plates = ReturnType<typeof usePlates>
