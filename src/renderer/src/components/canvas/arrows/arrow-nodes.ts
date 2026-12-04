import type { Node } from '@xyflow/react'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { ArrowNode, ArrowNodeData } from '../whiteboard/whiteboard-node-types'
import { resolveArrow, type ArrowBox } from './arrow-geometry'

export function arrowEndpointNodes(items: readonly CanvasItem[], live: readonly Node[] = []) {
  const nodes = new Map(live.map((node) => [node.id, node]))
  const panes = new Map<string, Node>()
  for (const node of live) {
    if (!node.hidden && node.data.kind === 'agent' && typeof node.data.itemId === 'string') {
      panes.set(node.data.itemId, node)
    }
  }
  const byItem = new Map<string, { nodeId: string; box: ArrowBox }>()
  const absolute = (node: Node): { x: number; y: number } => {
    let x = node.position.x
    let y = node.position.y
    const seen = new Set([node.id])
    let parent = node.parentId ? nodes.get(node.parentId) : undefined
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id)
      x += parent.position.x
      y += parent.position.y
      parent = parent.parentId ? nodes.get(parent.parentId) : undefined
    }
    return { x, y }
  }
  for (const item of items) {
    if (item.kind === 'arrow' || item.kind === 'comment') {
      continue
    }
    if (item.kind === 'pane' || item.kind === 'bot') {
      const node = item.kind === 'pane' ? panes.get(item.id) : nodes.get(item.id)
      if (node) {
        byItem.set(item.id, {
          nodeId: node.id,
          box: { ...absolute(node), w: node.width ?? item.w, h: node.height ?? item.h }
        })
        continue
      }
      if (item.kind === 'pane') {
        continue
      }
    }
    byItem.set(item.id, {
      nodeId: item.id,
      box: {
        x: item.x,
        y: item.y,
        w: item.w,
        h: item.h,
        shape: item.kind === 'shape' ? item.shape : undefined
      }
    })
  }
  return byItem
}

export function buildArrowNodes(
  items: readonly CanvasItem[],
  live: readonly Node[] = []
): ArrowNode[] {
  const endpoints = arrowEndpointNodes(items, live)
  const boxes = new Map([...endpoints].map(([id, entry]) => [id, entry.box]))
  const existing = new Set(items.map((item) => item.id))
  return items.flatMap((item): ArrowNode[] => {
    if (item.kind !== 'arrow') {
      return []
    }
    if (
      [item.from, item.to].some(
        (anchor) =>
          'itemId' in anchor && existing.has(anchor.itemId) && !endpoints.has(anchor.itemId)
      )
    ) {
      return []
    }
    const resolved = resolveArrow(item.from, item.to, boxes)
    if (!resolved) {
      return []
    }
    const from = 'itemId' in item.from ? endpoints.get(item.from.itemId) : undefined
    const to = 'itemId' in item.to ? endpoints.get(item.to.itemId) : undefined
    const x = Math.min(resolved.from.x, resolved.to.x)
    const y = Math.min(resolved.from.y, resolved.to.y)
    const data: ArrowNodeData = {
      kind: 'arrow',
      itemId: item.id,
      rev: item.rev,
      locked: item.locked === true,
      label: item.label,
      stroke: item.stroke,
      strokeWidth: item.strokeWidth,
      startHead: item.startHead,
      endHead: item.endHead,
      originX: x,
      originY: y,
      fromItemId: 'itemId' in item.from ? item.from.itemId : undefined,
      fromNodeId: from?.nodeId,
      fromX: from?.box.x ?? ('x' in item.from ? item.from.x : 0),
      fromY: from?.box.y ?? ('y' in item.from ? item.from.y : 0),
      fromW: from?.box.w,
      fromH: from?.box.h,
      fromShape: from?.box.shape,
      toItemId: 'itemId' in item.to ? item.to.itemId : undefined,
      toNodeId: to?.nodeId,
      toX: to?.box.x ?? ('x' in item.to ? item.to.x : 0),
      toY: to?.box.y ?? ('y' in item.to ? item.to.y : 0),
      toW: to?.box.w,
      toH: to?.box.h,
      toShape: to?.box.shape
    }
    return [
      {
        id: item.id,
        type: 'canvasArrow',
        position: { x, y },
        width: Math.max(1, Math.abs(resolved.to.x - resolved.from.x)),
        height: Math.max(1, Math.abs(resolved.to.y - resolved.from.y)),
        zIndex: item.z,
        draggable: !item.locked && !('itemId' in item.from) && !('itemId' in item.to),
        style: { pointerEvents: 'none' },
        data
      }
    ]
  })
}
