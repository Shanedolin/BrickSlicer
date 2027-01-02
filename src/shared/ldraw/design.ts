import type { PartLine, Resolution } from '../types'

/** Preserve a plain mold for fitting, then project its exact printed counterpart.
 * A user override must never receive a pattern from a different mold. */
export function designFor(line: PartLine, resolution?: Resolution): string | undefined {
  const match = resolution?.match
  if (!match || match.kind === 'custom') return
  const patterned = /\bpattern\b/i.test(match.name)
  if (match.kind === 'chosen') return patterned ? match.ldrawId : undefined
  if (patterned && ['exact', 'moved', 'listed'].includes(match.kind)) return match.ldrawId
  if (!line.printed || match.kind !== 'printed') return
  const listed = resolution.candidates.filter(c => c.kind === 'listed' && /\bpattern\b/i.test(c.name))
  if (listed.length === 1) return listed[0].ldrawId
}
