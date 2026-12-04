import { lstatSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurableSync } from '../../filesystem/durable-file-write'
import { CANVAS_ASSET_ID_PATTERN, type CanvasAssetStore } from './canvas-asset-store'

const GRACE_MS = 7 * 24 * 60 * 60 * 1000
const STALE_PART_MS = 60 * 60 * 1000
const PART_NAME = /^\.upload-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.part$/
const MARKER_PREFIX = '.orphan-'
const RAW_HASH = /^[0-9a-f]{64}$/i

function markAssets(inventory: readonly unknown[]): Set<string> {
  const hashes = new Set<string>()
  const pending: unknown[] = [...inventory]
  const visited = new Set<object>()
  while (pending.length > 0) {
    const value = pending.pop()
    if (typeof value === 'string') {
      if (RAW_HASH.test(value)) {
        hashes.add(value.toLowerCase())
      }
    } else if (typeof value === 'object' && value !== null && !visited.has(value)) {
      visited.add(value)
      for (const [key, entry] of Object.entries(value)) {
        if (RAW_HASH.test(key)) {
          hashes.add(key.toLowerCase())
        }
        pending.push(entry)
      }
    }
  }
  return hashes
}

/** Startup only, in the same synchronous boundary as publication and board mutation. */
export function collectCanvasAssets(
  store: CanvasAssetStore,
  inventory: () => readonly unknown[] | undefined,
  now: number
): void {
  if (!lstatSync(store.root, { throwIfNoEntry: false })?.isDirectory()) {
    return
  }
  const names = readdirSync(store.root)
  let referenced: Set<string> | undefined
  try {
    const roots = inventory()
    if (roots !== undefined) {
      referenced = markAssets(roots)
    }
  } catch {
    // An unreadable generation invalidates the absence observation.
  }
  for (const name of names) {
    const path = join(store.root, name)
    try {
      const entry = lstatSync(path, { throwIfNoEntry: false })
      if (!entry?.isFile()) {
        continue
      }
      if (PART_NAME.test(name)) {
        if (now - entry.mtimeMs > STALE_PART_MS && !store.isStaged(path)) {
          rmSync(path)
        }
        continue
      }
      if (name.startsWith(MARKER_PREFIX)) {
        const id = name.slice(MARKER_PREFIX.length)
        if (CANVAS_ASSET_ID_PATTERN.test(id) && (!referenced || referenced.has(id))) {
          store.claim(id)
        }
        continue
      }
      if (!referenced || !CANVAS_ASSET_ID_PATTERN.test(name) || referenced.has(name)) {
        continue
      }
      const marker = join(store.root, `${MARKER_PREFIX}${name}`)
      const stat = lstatSync(marker, { throwIfNoEntry: false })
      if (!stat) {
        writeFileDurableSync(durableWriteTempPath(marker), marker, String(now), 0o600)
      } else if (stat.isFile() && stat.size <= 16) {
        const raw = readFileSync(marker, 'utf8')
        const since = Number(raw)
        if (/^\d+$/.test(raw) && Number.isSafeInteger(since) && now - since > GRACE_MS) {
          rmSync(path)
          store.claim(name)
        }
      }
    } catch {
      // Preserve unreadable artifacts and retry on startup.
    }
  }
}
