import type { Candidate, MatchKind, Resolution } from '../types'
import { partKey, type LdrawSource } from './source'

/** A row of Rebrickable's part_relationships.csv: P print, T pattern, M mold, A alternate. */
export interface Relation {
  type: string
  child: string
  parent: string
}

const PRINT_SUFFIX = /(pr|pat|pb)\d.*$/i
export const CUSTOM = 'stl:'

/** Rebrickable numbers that LDraw lists in part keywords, e.g. 98560 on 3684c. */
function listedNumbers(source: LdrawSource): Map<string, string[]> {
  const listed = new Map<string, string[]>()
  for (const key of source.keys()) {
    const match = /^parts\/([^/]+)\.dat$/.exec(key)
    if (!match) continue
    for (const line of source.read(key).slice(0, 3000).split('\n')) {
      if (!line.includes('!KEYWORDS')) continue
      for (const [, number] of line.matchAll(/Rebrickable\s+([0-9a-z]+)/gi)) {
        const id = number.toLowerCase()
        listed.set(id, [...(listed.get(id) ?? []), match[1]])
      }
    }
  }
  return listed
}

export function createResolver(source: LdrawSource, relations: Relation[]) {
  let listed: Map<string, string[]> | null = null
  const byPart = new Map<string, Relation[]>()
  for (const relation of relations) {
    for (const part of [relation.child, relation.parent]) {
      const list = byPart.get(part)
      if (list) list.push(relation)
      else byPart.set(part, [relation])
    }
  }

  /** Loads a candidate, following "~Moved to" redirects. */
  function candidate(ldrawId: string, kind: MatchKind): Candidate | null {
    let id = ldrawId.toLowerCase()
    let moved = false
    for (let hop = 0; hop < 5; hop++) {
      const key = partKey(id)
      if (!source.has(key)) return null
      const text = source.read(key)
      const title = text.split('\n', 1)[0].trim().replace(/^0\s+/, '')
      const redirect = /^~Moved to\s+(\S+)/i.exec(title)
      if (!redirect) {
        return {
          ldrawId: id,
          name: title.replace(/\s+/g, ' '),
          kind: moved && kind === 'exact' ? 'moved' : kind,
          unofficial: source.isUnofficial(key)
        }
      }
      id = redirect[1].toLowerCase().replace(/\.dat$/, '')
      moved = true
    }
    return null
  }

  const related = (part: string, type: string): Relation[] =>
    (byPart.get(part) ?? []).filter((relation) => relation.type === type)

  const other = (relation: Relation, part: string): string =>
    relation.child === part ? relation.parent : relation.child

  function resolve(part: string, chosen?: string): Resolution {
    const candidates: Candidate[] = []
    const add = (id: string, kind: MatchKind): void => {
      const found = candidate(id, kind)
      if (found && !candidates.some((c) => c.ldrawId === found.ldrawId)) candidates.push(found)
    }
    const addListed = (number: string, kind: MatchKind): void => {
      listed ??= listedNumbers(source)
      for (const id of listed.get(number.toLowerCase()) ?? []) add(id, kind)
    }

    add(part, 'exact')

    const direct = candidates.some((c) => c.kind === 'exact' || c.kind === 'moved')
    if (!direct) {
      // Printed and patterned parts point at their plain mold through "parent"
      const bases = [...related(part, 'P'), ...related(part, 'T')]
        .filter((relation) => relation.child === part)
        .map((relation) => relation.parent)

      // A print doesn't change the shape, so the plain mold beats a patterned model
      for (const base of bases) add(base, 'printed')
      addListed(part, 'listed')
      if (!candidates.some((c) => c.kind === 'printed')) {
        for (const base of bases) addListed(base, 'printed')
      }
    }

    // Other molds and alternates are offered even when there's a direct match, for overrides
    for (const relation of related(part, 'M')) add(other(relation, part), 'mold')
    for (const relation of related(part, 'A')) add(other(relation, part), 'alternate')

    if (candidates.length === 0 && PRINT_SUFFIX.test(part)) {
      const base = part.replace(PRINT_SUFFIX, '')
      add(base, 'printed')
      addListed(base, 'printed')
      for (const relation of related(base, 'M')) add(other(relation, base), 'mold')
    }

    // "=" titles are LDraw aliases: the same shape under another number
    const distinct = candidates.filter((c) => !c.name.startsWith('='))
    const options = distinct.length ? distinct : candidates

    if (chosen) {
      const picked = chosenCandidate(chosen)
      if (picked) {
        // Swapped in where it already sits, so the choices don't jump around
        const at = options.findIndex((c) => c.ldrawId === picked.ldrawId)
        if (at >= 0) options[at] = picked
        else options.push(picked)
        return { part, match: picked, candidates: options, needsCheck: false }
      }
    }

    const match = options[0] ?? null
    const needsCheck =
      match !== null &&
      (match.kind === 'mold' ||
        match.kind === 'alternate' ||
        (match.kind === 'listed' && options.length > 1) ||
        (match.kind === 'printed' && options.filter((c) => c.kind === 'printed').length > 1))

    return { part, match, candidates: options, needsCheck }
  }

  /** A saved choice: an LDraw number, or "stl:<file>" for the user's own model. */
  function chosenCandidate(chosen: string): Candidate | null {
    if (chosen.startsWith(CUSTOM)) {
      return { ldrawId: chosen, name: 'Your STL file', kind: 'custom', unofficial: false }
    }
    const found = candidate(chosen, 'chosen')
    return found && { ...found, kind: 'chosen' }
  }

  return { resolve }
}
