import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { isWhiteboardItem } from '../properties/properties-bar-actions'

function doomedItems(items: readonly CanvasItem[], selectedIds: readonly string[]): CanvasItem[] {
  const selected = new Set(selectedIds)
  return items.filter(
    (item) => selected.has(item.id) && isWhiteboardItem(item) && item.locked !== true
  )
}

/** One batch: surviving members of a deleted frame are released first; locked and live items stay. */
export function deleteWhiteboardOps(
  items: readonly CanvasItem[],
  selectedIds: readonly string[]
): CanvasOp[] {
  const doomed = doomedItems(items, selectedIds)
  const doomedIds = new Set(doomed.map((item) => item.id))
  const frameIds = new Set(doomed.filter((item) => item.kind === 'frame').map((item) => item.id))
  const released: CanvasOp[] = items
    .filter(
      (item) => item.frameId !== null && frameIds.has(item.frameId) && !doomedIds.has(item.id)
    )
    .map((item) => ({
      op: 'update',
      id: item.id,
      expectedRev: item.rev,
      patch: { frameId: null }
    }))
  const removals: CanvasOp[] = [
    ...doomed.filter((item) => item.kind !== 'frame'),
    ...doomed.filter((item) => item.kind === 'frame')
  ].map((item) => ({ op: 'delete', id: item.id, expectedRev: item.rev }))
  return [...released, ...removals]
}
