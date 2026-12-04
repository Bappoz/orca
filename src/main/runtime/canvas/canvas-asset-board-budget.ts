import type { CanvasBoard, CanvasItem } from '../../../shared/canvas/canvas-model'
import { normalizeRuntimeRelativePath } from '../files/paths/runtime-relative-paths'
import type { CanvasAssetStore } from './canvas-asset-store'
import type { CanvasActor } from '../../../shared/canvas/canvas-ops'
import { requireBoardActor } from './canvas-permission'
import { CanvasError } from './canvas-error'

const BOARD_ASSET_BYTES = 250 * 1024 * 1024

export function canvasItemAssetId(item: CanvasItem): string | undefined {
  if (item.kind === 'file' && item.source.kind === 'asset') {
    return item.source.assetId
  }
  return item.kind === 'browser' ? item.snapshot?.assetId : undefined
}

function assetIds(items: readonly CanvasItem[]): Set<string> {
  const ids = new Set<string>()
  for (const item of items) {
    const id = canvasItemAssetId(item)
    if (id) {
      ids.add(id)
    }
  }
  return ids
}

function validateWorktreePath(path: string): void {
  try {
    if (/^[a-z]:|\0/i.test(path) || !normalizeRuntimeRelativePath(path)) {
      throw new Error('invalid_relative_path')
    }
  } catch {
    throw new CanvasError('invalid_argument', 'Canvas file requires a workspace-relative path.')
  }
}

/** Run under the asset lock, and fence the board revision again before saving. */
export async function prepareCanvasAssetWrite(
  assets: CanvasAssetStore | undefined,
  next: CanvasBoard,
  previous: CanvasBoard,
  introduced: readonly CanvasItem[],
  options: { duplicate?: boolean; caller?: string }
): Promise<string[]> {
  const before = assetIds(previous.items)
  const after = assetIds(next.items)
  const checked = new Map<string, Awaited<ReturnType<CanvasAssetStore['describe']>>>()
  const describe = async (id: string) => {
    if (!checked.has(id)) {
      try {
        checked.set(id, await assets?.describe(id))
      } catch {
        throw new CanvasError('invalid_argument', 'Canvas asset metadata is unavailable.')
      }
    }
    return checked.get(id)
  }
  const claims = new Set<string>()
  for (const item of introduced) {
    if (item.kind === 'file' && item.source.kind === 'worktree') {
      validateWorktreePath(item.source.path)
    }
    const id = canvasItemAssetId(item)
    if (!id) {
      continue
    }
    if (!before.has(id) && !assets?.canAttach(next.id, id, options.caller)) {
      throw new CanvasError('not_permitted', 'Canvas asset is unavailable for this board.')
    }
    const metadata = await describe(id)
    if (
      !metadata ||
      (item.kind === 'file' &&
        item.source.kind === 'asset' &&
        (metadata.bytes !== item.source.bytes || metadata.mime !== item.source.mime))
    ) {
      throw new CanvasError('invalid_argument', 'Canvas asset metadata no longer matches.')
    }
    claims.add(id)
  }
  if (claims.size > 0 || options.duplicate) {
    const bytes = async (ids: Set<string>): Promise<number> => {
      let total = 0
      for (const id of ids) {
        total += (await describe(id))?.bytes ?? 0
      }
      return total
    }
    const total = await bytes(after)
    if (total > BOARD_ASSET_BYTES && (options.duplicate || total > (await bytes(before)))) {
      throw new CanvasError('limit_exceeded', 'Canvas board assets exceed the 250 MiB limit.')
    }
    for (const id of claims) {
      try {
        await assets?.claim(id)
      } catch {
        throw new CanvasError('invalid_argument', 'Canvas asset could not be claimed.')
      }
    }
  }
  return Array.from(before).filter((id) => !after.has(id))
}

export function prepareAppliedCanvasAssets(
  assets: CanvasAssetStore | undefined,
  before: CanvasBoard,
  result: { board: CanvasBoard; upserted: readonly CanvasItem[]; removed: readonly string[] },
  actor: CanvasActor,
  caller?: string
): Promise<string[]> | undefined {
  const existing = new Map(before.items.map((item) => [item.id, item]))
  const introduced = result.upserted.filter((item) => {
    const previous = existing.get(item.id)
    return !previous || canvasItemAssetId(previous) !== canvasItemAssetId(item)
  })
  if (introduced.some((item) => item.kind === 'file')) {
    requireBoardActor(actor)
  }
  if (
    result.removed.length ||
    introduced.some((item) => item.kind === 'file' || item.kind === 'browser')
  ) {
    return prepareCanvasAssetWrite(assets, result.board, before, introduced, { caller })
  }
  return undefined
}
