/** Arranging loose pieces on build plates. Millimetres, with (0, 0) at the bed's front left. */

export interface Area {
  x: number
  y: number
  width: number
  depth: number
}

export interface Bed {
  width: number
  depth: number
  height: number
  /** Where nothing may go, such as the P1P's filament cutter corner */
  keepOut: Area[]
  /** What every nozzle can reach, when that's less than the whole bed */
  reach?: Area
}

export interface Piece {
  id: string
  width: number
  depth: number
  height: number
  count: number
}

export interface Placement {
  id: string
  /** Centre of the piece */
  x: number
  y: number
  /** Turned a quarter turn, so width and depth swap */
  turned: boolean
}

export interface Packed {
  plates: Placement[][]
  /** Pieces that don't fit this printer at all */
  tooBig: string[]
}

/** Kept clear around the edge of the bed */
export const EDGE = 5
export const DEFAULT_SPACING = 3
/** Bambu Studio's limit for one project */
export const MAX_PLATES = 36
/** And for how many filaments one project can hold */
export const MAX_FILAMENTS = 32

/**
 * Gives every color a filament slot, sharing one between colors that load the
 * same filament. There's a second project only if one can't hold them all.
 */
export function filamentSlots<F extends { brand: string; type: string; name: string; hex: string }>(
  colors: { id: number; filament: F }[],
  max = MAX_FILAMENTS
): { filaments: F[]; slots: Record<number, number> }[] {
  const projects: { filaments: F[]; slots: Record<number, number> }[] = []
  const same = (a: F, b: F): boolean =>
    a.brand === b.brand && a.type === b.type && a.name === b.name && a.hex === b.hex

  for (const { id, filament } of colors) {
    let project = projects.at(-1)
    let found = project?.filaments.findIndex((other) => same(other, filament)) ?? -1
    if (!project || (found < 0 && project.filaments.length === max)) {
      projects.push((project = { filaments: [], slots: {} }))
    }
    if (found < 0) found = project.filaments.push(filament) - 1
    project.slots[id] = found + 1
  }
  return projects
}

const overlaps = (a: Area, b: Area): boolean =>
  a.x < b.x + b.width - 1e-6 &&
  b.x < a.x + a.width - 1e-6 &&
  a.y < b.y + b.depth - 1e-6 &&
  b.y < a.y + a.depth - 1e-6

const contains = (outer: Area, inner: Area): boolean =>
  inner.x >= outer.x - 1e-6 &&
  inner.y >= outer.y - 1e-6 &&
  inner.x + inner.width <= outer.x + outer.width + 1e-6 &&
  inner.y + inner.depth <= outer.y + outer.depth + 1e-6

/** The free rectangles left once `used` is taken out of them (the MaxRects method). */
function take(free: Area[], used: Area): Area[] {
  const out: Area[] = []
  for (const f of free) {
    if (!overlaps(f, used)) {
      out.push(f)
      continue
    }
    const right = used.x + used.width
    const back = used.y + used.depth
    if (used.x > f.x) out.push({ ...f, width: used.x - f.x })
    if (right < f.x + f.width) out.push({ ...f, x: right, width: f.x + f.width - right })
    if (used.y > f.y) out.push({ ...f, depth: used.y - f.y })
    if (back < f.y + f.depth) out.push({ ...f, y: back, depth: f.y + f.depth - back })
  }
  return out.filter(
    (a, i) => !out.some((b, j) => i !== j && contains(b, a) && (j < i || !contains(a, b)))
  )
}

interface Spot {
  area: Area
  turned: boolean
}

/** The spot nearest the front, then the left, which gives tidy rows. */
function find(free: Area[], width: number, depth: number): Spot | null {
  let best: Spot | null = null
  let bestScore = [Infinity, Infinity]
  for (const f of free) {
    for (const turned of [false, true]) {
      const w = turned ? depth : width
      const d = turned ? width : depth
      if (w > f.width + 1e-6 || d > f.depth + 1e-6) continue
      const score = [f.y + d, f.x]
      if (score[0] < bestScore[0] - 1e-6 || (score[0] < bestScore[0] + 1e-6 && score[1] < bestScore[1])) {
        best = { area: { x: f.x, y: f.y, width: w, depth: d }, turned }
        bestScore = score
      }
    }
  }
  return best
}

function usable(bed: Bed): Area {
  const reach = bed.reach ?? { x: 0, y: 0, width: bed.width, depth: bed.depth }
  const x = Math.max(EDGE, reach.x)
  const y = Math.max(EDGE, reach.y)
  return {
    x,
    y,
    width: Math.min(bed.width - EDGE, reach.x + reach.width) - x,
    depth: Math.min(bed.depth - EDGE, reach.y + reach.depth) - y
  }
}

export function packPlates(pieces: Piece[], bed: Bed, spacing: number): Packed {
  const inside = usable(bed)
  // Every piece carries its gap on its far sides, so the area grows by one gap too
  const empty = (): Area[] =>
    bed.keepOut.reduce(
      (free, k) => take(free, { ...k, width: k.width + spacing, depth: k.depth + spacing }),
      [{ ...inside, width: inside.width + spacing, depth: inside.depth + spacing }]
    )

  const queue = [...pieces].sort(
    (a, b) =>
      Math.max(b.width, b.depth) - Math.max(a.width, a.depth) ||
      b.width * b.depth - a.width * a.depth ||
      a.id.localeCompare(b.id)
  )
  const plates: { free: Area[]; items: Placement[]; used: Area[] }[] = []
  const tooBig: string[] = []

  for (const piece of queue) {
    const width = piece.width + spacing
    const depth = piece.depth + spacing
    if (piece.height > bed.height || !find(empty(), width, depth)) {
      tooBig.push(piece.id)
      continue
    }
    let first = 0
    for (let n = 0; n < piece.count; n++) {
      let index = first
      let spot: Spot | null = null
      for (; index < plates.length; index++) {
        spot = find(plates[index].free, width, depth)
        if (spot) break
      }
      if (!spot) {
        plates.push({ free: empty(), items: [], used: [] })
        spot = find(plates[index].free, width, depth)!
      }
      first = index // identical pieces never fit a plate the last one couldn't
      const plate = plates[index]
      plate.free = take(plate.free, spot.area)
      const taken = { ...spot.area, width: spot.area.width - spacing, depth: spot.area.depth - spacing }
      plate.used.push(taken)
      plate.items.push({
        id: piece.id,
        x: taken.x + taken.width / 2,
        y: taken.y + taken.depth / 2,
        turned: spot.turned
      })
    }
  }

  return { plates: plates.map((plate) => centre(plate.items, plate.used, inside, bed.keepOut, spacing)), tooBig }
}

/** Moves a part-filled plate's pieces to the middle, unless that runs into a keep-out area. */
function centre(items: Placement[], used: Area[], inside: Area, keepOut: Area[], spacing: number): Placement[] {
  const shift = (low: number[], high: number[], start: number, size: number): number =>
    start + size / 2 - (Math.min(...low) + Math.max(...high)) / 2
  const dx = shift(
    used.map((a) => a.x),
    used.map((a) => a.x + a.width),
    inside.x,
    inside.width
  )
  const dy = shift(
    used.map((a) => a.y),
    used.map((a) => a.y + a.depth),
    inside.y,
    inside.depth
  )
  const clear = ([mx, my]: number[]): boolean =>
    used.every((a) =>
      keepOut.every(
        (k) =>
          !overlaps(
            { x: a.x + mx, y: a.y + my, width: a.width + spacing, depth: a.depth + spacing },
            { ...k, width: k.width + spacing, depth: k.depth + spacing }
          )
      )
    )
  const [mx, my] = [[dx, dy], [dx, 0], [0, dy]].find(clear) ?? [0, 0]
  return items.map((item) => ({ ...item, x: item.x + mx, y: item.y + my }))
}

/** Where Bambu Studio puts plate `index` of `count`: a near-square grid, a fifth of a bed apart. */
export function plateOrigin(index: number, count: number, bed: Bed): [number, number] {
  const columns = Math.ceil(Math.sqrt(count))
  const column = index % columns
  const row = Math.floor(index / columns)
  return [column * bed.width * 1.2, row === 0 ? 0 : -row * bed.depth * 1.2]
}
