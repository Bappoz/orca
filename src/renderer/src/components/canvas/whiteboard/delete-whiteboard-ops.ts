import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { Node } from '@xyflow/react'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { isWhiteboardItem } from '../properties/properties-bar-actions'
import { arrowEndpointNodes } from '../arrows/arrow-nodes'
import { resolveArrow } from '../arrows/arrow-geometry'

/** The Delete key reaches these; bots have no colour or stroke, so they are not whiteboard items. */
function isDeletableByUser(item: CanvasItem): boolean {
  return item.kind === 'bot' || item.kind === 'browser' || isWhiteboardItem(item)
}

function doomedItems(items: readonly CanvasItem[], selectedIds: readonly string[]): CanvasItem[] {
  const selected = new Set(selectedIds)
  return items.filter(
    (item) =>
      selected.has(item.id) &&
      (isDeletableByUser(item) || item.kind === 'pane') &&
      item.locked !== true
  )
}

/** Release surviving references before deleting their targets, including locked connectors. */
export function deleteWhiteboardOps(
  items: readonly CanvasItem[],
  selectedIds: readonly string[],
  live: readonly Node[] = []
): CanvasOp[] {
  const selected = new Set(selectedIds)
  return deleteCanvasItemOps(
    items,
    items.filter((item) => selected.has(item.id) && isDeletableByUser(item)).map((item) => item.id),
    live
  )
}

export function deleteCanvasItemOps(
  items: readonly CanvasItem[],
  selectedIds: readonly string[],
  live: readonly Node[] = []
): CanvasOp[] {
  const doomed = doomedItems(items, selectedIds)
  const doomedIds = new Set(doomed.map((item) => item.id))
  const frameIds = new Set(doomed.filter((item) => item.kind === 'frame').map((item) => item.id))
  const boxes = new Map([...arrowEndpointNodes(items, live)].map(([id, entry]) => [id, entry.box]))
  const detached: CanvasOp[] = []
  for (const item of items) {
    if (item.kind === 'comment' && item.attachedTo && doomedIds.has(item.attachedTo)) {
      const box = boxes.get(item.attachedTo)
      detached.push({
        op: 'update',
        id: item.id,
        expectedRev: item.rev,
        patch: {
          attachedTo: null,
          ...(item.pageRef ? { pageRef: { ...item.pageRef, orphaned: true } } : {}),
          x: box ? box.x + box.w : item.x,
          y: box?.y ?? item.y
        }
      })
    }
    if (item.kind !== 'arrow' || doomedIds.has(item.id)) {
      continue
    }
    const from = 'itemId' in item.from && doomedIds.has(item.from.itemId)
    const to = 'itemId' in item.to && doomedIds.has(item.to.itemId)
    if (!from && !to) {
      continue
    }
    const resolved = resolveArrow(item.from, item.to, boxes)
    if (!resolved) {
      continue
    }
    // The other end may be a hidden pane (collapsed Run): only an end whose box is known is frozen,
    // so the arrow still lets go of the deleted item and undo can reattach it.
    const known = (anchor: typeof item.from): boolean =>
      !resolved.dangling || ('itemId' in anchor && boxes.has(anchor.itemId))
    const patch = {
      ...(from && known(item.from) ? { from: resolved.from } : {}),
      ...(to && known(item.to) ? { to: resolved.to } : {})
    }
    if (Object.keys(patch).length > 0) {
      detached.push({ op: 'update', id: item.id, expectedRev: item.rev, patch })
    }
  }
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
  const updates = new Map<string, Extract<CanvasOp, { op: 'update' }>>()
  for (const op of [...released, ...detached]) {
    if (op.op === 'update') {
      updates.set(op.id, { ...op, patch: { ...updates.get(op.id)?.patch, ...op.patch } })
    }
  }
  return [...updates.values(), ...removals]
}
