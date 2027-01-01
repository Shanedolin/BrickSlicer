import { existsSync } from 'node:fs'
import type { RecentProject } from '../shared/types'
import { readJson, writeJson } from './store'

const MAX_RECENT = 8

export async function listRecent(store: string): Promise<RecentProject[]> {
  const list = await readJson<RecentProject[]>(store, [])
  return list.filter((entry) => existsSync(entry.filePath))
}

export async function addRecent(store: string, entry: RecentProject): Promise<void> {
  const others = (await listRecent(store)).filter((other) => other.filePath !== entry.filePath)
  await writeJson(store, [entry, ...others].slice(0, MAX_RECENT))
}
