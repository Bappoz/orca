import type { CanvasBoard, CanvasItem } from '../../../shared/canvas/canvas-model'
import { normalizeRuntimeRelativePath } from '../files/paths/runtime-relative-paths'
import type { CanvasAssetStore } from './canvas-asset-store'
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

/** Keep this synchronous with the board write, so the budget always sees the latest revision. */
export function prepareCanvasAssetWrite(
  assets: CanvasAssetStore | undefined,
  next: CanvasBoard,
  previous: CanvasBoard,
  introduced: readonly CanvasItem[],
  options: { duplicate?: boolean; caller?: string }
): string[] {
  const before = assetIds(previous.items)
  const after = assetIds(next.items)
  const checked = new Map<string, ReturnType<CanvasAssetStore['describe']>>()
  const describe = (id: string) => {
    if (!checked.has(id)) {
      try {
        checked.set(id, assets?.describe(id))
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
    const metadata = describe(id)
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
    const bytes = (ids: Set<string>) =>
      Array.from(ids).reduce((sum, id) => sum + (describe(id)?.bytes ?? 0), 0)
    const total = bytes(after)
    if (total > BOARD_ASSET_BYTES && (options.duplicate || total > bytes(before))) {
      throw new CanvasError('limit_exceeded', 'Canvas board assets exceed the 250 MiB limit.')
    }
    for (const id of claims) {
      try {
        assets?.claim(id)
      } catch {
        throw new CanvasError('invalid_argument', 'Canvas asset could not be claimed.')
      }
    }
  }
  return Array.from(before).filter((id) => !after.has(id))
}
