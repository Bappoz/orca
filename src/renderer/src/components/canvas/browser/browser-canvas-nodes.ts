import type { Node } from '@xyflow/react'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'

export function withoutBrowserPinNodes<T extends Node>(
  nodes: T[],
  items: readonly CanvasItem[]
): T[] {
  const browserIds = new Set(items.flatMap((item) => (item.kind === 'browser' ? [item.id] : [])))
  if (!browserIds.size) {
    return nodes
  }
  const pins = new Set(
    items.flatMap((item) =>
      item.kind === 'comment' &&
      item.pageRef &&
      item.attachedTo === item.pageRef.itemId &&
      browserIds.has(item.attachedTo)
        ? [item.id]
        : []
    )
  )
  return pins.size ? nodes.filter((node) => !pins.has(node.id)) : nodes
}
