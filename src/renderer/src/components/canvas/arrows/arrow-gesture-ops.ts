import type { Node } from '@xyflow/react'
import type { CanvasAnchor, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { inkStrokeHit } from '../ink/ink-erase-hit-test'
import { arrowEndpointNodes } from './arrow-nodes'
import type { ArrowPoint } from './arrow-geometry'

type ArrowItem = Extract<CanvasItem, { kind: 'arrow' }>

export function arrowTarget(
  items: readonly CanvasItem[],
  point: ArrowPoint,
  zoom: number,
  live: readonly Node[] = []
): CanvasAnchor {
  const endpoints = arrowEndpointNodes(items, live)
  let target: CanvasItem | undefined
  for (const item of items) {
    const box = endpoints.get(item.id)?.box
    if (!box || item.kind === 'arrow') {
      continue
    }
    const dx = Math.abs(point.x - box.x - box.w / 2) / Math.max(0.5, box.w / 2)
    const dy = Math.abs(point.y - box.y - box.h / 2) / Math.max(0.5, box.h / 2)
    const inside =
      box.shape === 'ellipse'
        ? dx * dx + dy * dy <= 1
        : box.shape === 'diamond'
          ? dx + dy <= 1
          : dx <= 1 && dy <= 1
    const border = Math.min(
      point.x - box.x,
      box.x + box.w - point.x,
      point.y - box.y,
      box.y + box.h - point.y
    )
    if (
      !inside ||
      (item.kind === 'frame' && border * zoom > 12) ||
      (item.kind === 'ink' && !inkStrokeHit(item, point, point, zoom))
    ) {
      continue
    }
    if (!target || item.z >= target.z) {
      target = item
    }
  }
  return target ? { itemId: target.id } : point
}

function sameBoundItem(from: CanvasAnchor, to: CanvasAnchor): boolean {
  return 'itemId' in from && 'itemId' in to && from.itemId === to.itemId
}

export function arrowCreateOp(
  from: CanvasAnchor,
  to: CanvasAnchor,
  start: ArrowPoint,
  end: ArrowPoint,
  zoom: number
): CanvasOp | null {
  return sameBoundItem(from, to) || Math.hypot(end.x - start.x, end.y - start.y) * zoom < 8
    ? null
    : { op: 'create', item: { kind: 'arrow', from, to, label: '' } }
}

export function arrowEndOp(
  item: ArrowItem,
  end: 'from' | 'to',
  anchor: CanvasAnchor
): CanvasOp | null {
  const other = end === 'from' ? item.to : item.from
  if (item.locked || sameBoundItem(anchor, other)) {
    return null
  }
  return { op: 'update', id: item.id, expectedRev: item.rev, patch: { [end]: anchor } }
}

export function arrowBodyDragOp(item: ArrowItem, position: ArrowPoint): CanvasOp | null {
  if (item.locked || 'itemId' in item.from || 'itemId' in item.to) {
    return null
  }
  const dx = position.x - Math.min(item.from.x, item.to.x)
  const dy = position.y - Math.min(item.from.y, item.to.y)
  if (dx === 0 && dy === 0) {
    return null
  }
  return {
    op: 'update',
    id: item.id,
    expectedRev: item.rev,
    patch: {
      from: { x: item.from.x + dx, y: item.from.y + dy },
      to: { x: item.to.x + dx, y: item.to.y + dy }
    }
  }
}
