import type { Node } from '@xyflow/react'
import type { CanvasInkPoint, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { CanvasItemDraft, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { normalizeInkGeometry } from '../../../../../shared/canvas/canvas-ink-geometry'
import { deleteWhiteboardOps } from '../whiteboard/delete-whiteboard-ops'
import { keepInkFragment, type InkItem } from './ink-partial-erase'

export type InkDraft = Extract<CanvasItemDraft, { kind: 'ink' }>
export type PartialEraseEdit = {
  stroke: InkItem
  fragments: readonly (readonly CanvasInkPoint[])[]
}

function collapseDuplicatePoints(points: readonly CanvasInkPoint[]): CanvasInkPoint[] {
  const result: CanvasInkPoint[] = []
  for (const point of points) {
    const last = result.at(-1)
    if (!last || last[0] !== point[0] || last[1] !== point[1]) {
      result.push(point)
    }
  }
  return result
}

export function inkFragmentToDraft(
  stroke: InkItem,
  absolutePoints: readonly CanvasInkPoint[]
): InkDraft | null {
  if (!keepInkFragment(absolutePoints)) {
    return null
  }
  const normalized = normalizeInkGeometry({ points: absolutePoints })
  const deduped = collapseDuplicatePoints(normalized.points)
  if (!keepInkFragment(deduped)) {
    return null
  }
  const geometry =
    deduped.length === normalized.points.length
      ? normalized
      : normalizeInkGeometry({ x: normalized.x, y: normalized.y, points: deduped })
  return {
    kind: 'ink',
    ...geometry,
    frameId: stroke.frameId,
    ...(stroke.stroke !== undefined ? { stroke: stroke.stroke } : {}),
    ...(stroke.strokeWidth !== undefined ? { strokeWidth: stroke.strokeWidth } : {})
  }
}

export function inkFragmentsToDrafts(
  stroke: InkItem,
  fragments: readonly (readonly CanvasInkPoint[])[]
): InkDraft[] {
  const drafts: InkDraft[] = []
  for (const fragment of fragments) {
    const draft = inkFragmentToDraft(stroke, fragment)
    if (draft) {
      drafts.push(draft)
    }
  }
  return drafts
}

/** Shifts normalized fragment drafts into the original stroke's local coordinates for live preview. */
export function inkDraftsToLocalPreview(
  drafts: readonly InkDraft[],
  originX: number,
  originY: number
): CanvasInkPoint[][] {
  return drafts.map((draft) => {
    const dx = (draft.x ?? 0) - originX
    const dy = (draft.y ?? 0) - originY
    return draft.points.map(([x, y, pressure]): CanvasInkPoint =>
      pressure === undefined ? [dx + x, dy + y] : [dx + x, dy + y, pressure]
    )
  })
}

/** Builds one atomic batch: detach updates, deletes topmost-first, creates lowest-first. */
export function buildPartialEraseOps(
  items: readonly CanvasItem[],
  edits: readonly PartialEraseEdit[],
  live: readonly Node[] = []
): CanvasOp[] {
  const byId = new Map(items.map((item, index) => [item.id, { item, index }]))
  const valid: { edit: PartialEraseEdit; index: number }[] = []
  for (const edit of edits) {
    const entry = byId.get(edit.stroke.id)
    if (
      entry &&
      entry.item.kind === 'ink' &&
      entry.item.locked !== true &&
      entry.item.rev === edit.stroke.rev
    ) {
      valid.push({ edit: { stroke: entry.item, fragments: edit.fragments }, index: entry.index })
    }
  }
  if (valid.length === 0) {
    return []
  }
  const deleteOps = deleteWhiteboardOps(
    items.toSorted((a, b) => b.z - a.z),
    valid.map((entry) => entry.edit.stroke.id),
    live
  )
  const deletedIds = new Set(deleteOps.flatMap((op) => (op.op === 'delete' ? [op.id] : [])))
  const creates: CanvasOp[] = valid
    .filter((entry) => deletedIds.has(entry.edit.stroke.id))
    .toSorted((a, b) => a.edit.stroke.z - b.edit.stroke.z || a.index - b.index)
    .flatMap((entry) =>
      inkFragmentsToDrafts(entry.edit.stroke, entry.edit.fragments).map((item): CanvasOp => ({
        op: 'create',
        item
      }))
    )
  return [...deleteOps, ...creates]
}
