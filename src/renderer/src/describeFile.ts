/** "rebrickable_parts_72046-1-game-boy.csv" becomes title "Game Boy", set "72046-1". */
export function describeFile(fileName: string): { title: string; set: string | null } {
  const base = fileName.replace(/\.csv$/i, '').replace(/^rebrickable_parts_/i, '')
  const match = /^(\d+-\d+)-(.+)$/.exec(base)
  if (!match) return { title: base, set: null }
  const title = match[2].replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
  return { title, set: match[1] }
}
