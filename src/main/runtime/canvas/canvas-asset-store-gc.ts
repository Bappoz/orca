import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../../filesystem/durable-file-write'
import { canvasAssetReferences } from './canvas-asset-references'
import { canvasAssetStat } from './canvas-asset-blob'
import { CANVAS_ASSET_ID_PATTERN, type CanvasAssetStore } from './canvas-asset-store'

const GRACE_MS = 7 * 24 * 60 * 60 * 1000
const STALE_PART_MS = 60 * 60 * 1000
const PART_NAME = /^\.upload-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.part$/
const MARKER_PREFIX = '.orphan-'
type ReadInventory = () => Promise<readonly unknown[] | undefined>

/** Take the inventory and sweep under the publication and board asset write lock. */
export function collectCanvasAssets(
  store: CanvasAssetStore,
  inventory: ReadInventory,
  now: number,
  signal?: AbortSignal
): Promise<void> {
  return store.runExclusive(() => sweepCanvasAssets(store, inventory, now, signal))
}

async function sweepCanvasAssets(
  store: CanvasAssetStore,
  inventory: ReadInventory,
  now: number,
  signal: AbortSignal | undefined
): Promise<void> {
  if (signal?.aborted || !(await canvasAssetStat(store.root))?.isDirectory()) {
    return
  }
  const names = await readdir(store.root)
  let referenced: Set<string> | undefined
  try {
    const roots = await inventory()
    if (roots !== undefined) {
      referenced = canvasAssetReferences(roots)
    }
  } catch {
    // An unreadable generation invalidates the absence observation.
  }
  for (const name of names) {
    if (signal?.aborted) {
      return
    }
    const path = join(store.root, name)
    try {
      const entry = await canvasAssetStat(path)
      if (!entry?.isFile()) {
        continue
      }
      if (PART_NAME.test(name)) {
        if (now - entry.mtimeMs > STALE_PART_MS && !store.isStaged(path)) {
          await rm(path)
        }
        continue
      }
      if (name.startsWith(MARKER_PREFIX)) {
        const id = name.slice(MARKER_PREFIX.length)
        if (
          CANVAS_ASSET_ID_PATTERN.test(id) &&
          (!referenced || referenced.has(id) || !(await canvasAssetStat(join(store.root, id))))
        ) {
          await store.claim(id)
        }
        continue
      }
      if (!referenced || !CANVAS_ASSET_ID_PATTERN.test(name) || referenced.has(name)) {
        continue
      }
      const marker = join(store.root, `${MARKER_PREFIX}${name}`)
      const stat = await canvasAssetStat(marker)
      if (!stat) {
        await writeFileDurable(durableWriteTempPath(marker), marker, String(now), 0o600)
      } else if (stat.isFile() && stat.size <= 16) {
        const raw = await readFile(marker, 'utf8')
        const since = Number(raw)
        if (/^\d+$/.test(raw) && Number.isSafeInteger(since) && now - since > GRACE_MS) {
          await rm(path)
          await store.claim(name)
        }
      }
    } catch {
      // Preserve unreadable artifacts and retry on startup.
    }
  }
}
