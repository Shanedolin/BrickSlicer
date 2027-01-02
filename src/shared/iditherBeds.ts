import type { Bed } from './plates'

// Source layout limits. DWD places the finished model, brims and prime tower.
export const IDITHER_BEDS = {
  u1: { label: 'Snapmaker U1', width: 270, depth: 270, height: 270, keepOut: [] },
  p3c: { label: 'Bambu P3C', width: 256, depth: 256, height: 260, keepOut: [] }
} satisfies Record<string, Bed & { label: string }>
export type IDitherPrinter = keyof typeof IDITHER_BEDS
