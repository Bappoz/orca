import {
  currentWorkerEntryLayout,
  resolveWorkerThreadEntryPath
} from '../../../worker-threads/worker-thread-entry-path'
import { spawnWorkerThread } from '../../../worker-threads/worker-thread-spawn'
import type { CanvasAssetRecoveryLocation } from './canvas-asset-recovery-inventory'

export function runCanvasAssetInventoryWorker(
  location: CanvasAssetRecoveryLocation,
  signal?: AbortSignal
): Promise<readonly string[] | undefined> {
  if (signal?.aborted) {
    return Promise.resolve(undefined)
  }
  return new Promise((resolve) => {
    const entry = resolveWorkerThreadEntryPath(
      currentWorkerEntryLayout(__dirname),
      'canvas-asset-inventory-worker-entry.js'
    )
    const worker = spawnWorkerThread(entry, {
      name: 'orca-canvas-asset-inventory',
      workerData: location,
      execArgv: []
    })
    let hashes: string[] | undefined
    const terminate = (): void => {
      void worker.terminate().catch(() => {})
    }
    signal?.addEventListener('abort', terminate, { once: true })
    const timeout = setTimeout(terminate, 30_000)
    worker.on('message', (result: unknown) => {
      if (Array.isArray(result) && result.every((entry) => typeof entry === 'string')) {
        hashes = result
      }
    })
    worker.on('error', (error) => {
      console.warn('[canvas] Recovery inventory worker failed:', error.name)
      resolve(undefined)
    })
    worker.once('exit', (code) => {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', terminate)
      resolve(!signal?.aborted && code === 0 ? hashes : undefined)
    })
  })
}
