/**
 * Read access to the LDraw library. Keys are lowercase paths such as
 * "parts/3003.dat", "parts/s/3003s01.dat" or "p/stud.dat".
 */
export interface LdrawSource {
  has(key: string): boolean
  read(key: string): string
  isUnofficial(key: string): boolean
  keys(): Iterable<string>
}

export const partKey = (ldrawId: string): string => `parts/${ldrawId.toLowerCase()}.dat`

/** Resolves a reference found inside a .dat file, such as "s\3003s01.dat". */
export function findFile(source: LdrawSource, reference: string): string | null {
  const name = reference.trim().toLowerCase().replace(/\\/g, '/')
  for (const folder of ['parts/', 'p/']) {
    if (source.has(folder + name)) return folder + name
  }
  return null
}

export function memorySource(files: Record<string, string>, unofficial: string[] = []): LdrawSource {
  return {
    has: (key) => key in files,
    read: (key) => files[key],
    isUnofficial: (key) => unofficial.includes(key),
    keys: () => Object.keys(files)
  }
}
