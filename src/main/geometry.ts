import type { Worker } from 'node:worker_threads'
import type { Progress } from '../shared/types'
import createWorker from './geometry.worker?nodeWorker'
import type { GeometryJob, GeometryReply, WorkerPaths } from './geometryMessages'

interface Waiting {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
  onProgress?: (progress: Progress) => void
}

/** Runs geometry work on a worker thread so the window never freezes. */
export function createGeometry(paths: () => WorkerPaths) {
  let worker: Worker | null = null
  let nextId = 0
  const waiting = new Map<number, Waiting>()

  function failAll(error: Error): void {
    for (const job of waiting.values()) job.reject(error)
    waiting.clear()
    worker = null
  }

  function start(): Worker {
    const started = createWorker({ workerData: paths() })
    started.on('message', (reply: GeometryReply) => {
      const job = waiting.get(reply.id)
      if (!job) return
      if ('progress' in reply) return job.onProgress?.(reply.progress)
      waiting.delete(reply.id)
      if ('error' in reply) job.reject(new Error(reply.error))
      else job.resolve(reply.result)
    })
    // A worker that was stopped on purpose must not fail its replacement's jobs
    started.on('error', (error) => started === worker && failAll(error))
    started.on('exit', () => {
      if (started === worker) failAll(new Error('The geometry worker stopped unexpectedly.'))
    })
    return started
  }

  function run<Result>(job: GeometryJob, onProgress?: (progress: Progress) => void): Promise<Result> {
    worker ??= start()
    const id = ++nextId
    return new Promise<Result>((resolve, reject) => {
      waiting.set(id, { resolve: resolve as Waiting['resolve'], reject, onProgress })
      worker!.postMessage({ ...job, id })
    })
  }

  /** Lets go of the library files. The next job starts a fresh worker. */
  async function stop(): Promise<void> {
    const current = worker
    if (!current) return
    failAll(new Error('The part library is being updated.'))
    await current.terminate()
  }

  return { run, stop }
}
