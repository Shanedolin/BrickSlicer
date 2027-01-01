/** What Bambu Studio worked out when it sliced a project. */
export interface PlateEstimate {
  seconds: number
  grams: number
}

/** Reads a sliced project's Metadata/slice_info.config: one entry per plate. */
export function parseSliceInfo(xml: string): PlateEstimate[] {
  return [...xml.matchAll(/<plate>[\s\S]*?<\/plate>/g)].map(([plate]) => ({
    seconds: Number(/key="prediction" value="(\d+)"/.exec(plate)?.[1] ?? 0),
    grams: [...plate.matchAll(/used_g="([\d.]+)"/g)].reduce((sum, match) => sum + Number(match[1]), 0)
  }))
}
