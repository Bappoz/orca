import type { Node } from '@xyflow/react'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'

export type CommentPinData = {
  kind: 'comment'
  itemId: string
  rev: number
  locked: boolean
  replies: number
  resolved: boolean
  askedBot?: Extract<CanvasItem, { kind: 'comment' }>['askedBot']
}
export type CommentPin = Node<CommentPinData, 'canvasComment'>

export function buildCommentNodes(
  items: readonly CanvasItem[],
  parents: readonly Node[],
  showResolved = false
): CommentPin[] {
  const byItem = new Map<string, Node>()
  for (const node of parents) {
    if (
      typeof node.data.itemId === 'string' &&
      node.data.kind !== 'arrow' &&
      node.data.kind !== 'comment'
    ) {
      byItem.set(node.data.itemId, node)
    }
  }
  const existing = new Map(items.map((item) => [item.id, item]))
  const stacks = new Map<string, number>()
  return items.flatMap((item): CommentPin[] => {
    if (item.kind !== 'comment' || (item.resolved && !showResolved)) {
      return []
    }
    const target = item.attachedTo ? existing.get(item.attachedTo) : undefined
    if (target?.kind === 'browser' && item.pageRef?.itemId === target.id) {
      return []
    }
    const parent = item.attachedTo ? byItem.get(item.attachedTo) : undefined
    if (parent?.hidden || (target && !parent)) {
      return []
    }
    const stack = parent ? (stacks.get(parent.id) ?? 0) : 0
    if (parent) {
      stacks.set(parent.id, stack + 1)
    }
    return [
      {
        id: item.id,
        type: 'canvasComment',
        position: parent
          ? { x: parent.width ?? target?.w ?? 0, y: stack * 32 }
          : { x: item.x, y: item.y },
        ...(parent ? { parentId: parent.id } : {}),
        width: 32,
        height: 32,
        zIndex: item.z + 1,
        draggable: !parent && !item.locked,
        data: {
          kind: 'comment',
          itemId: item.id,
          rev: item.rev,
          locked: item.locked === true,
          replies: Math.max(0, item.thread.length - 1),
          resolved: item.resolved,
          askedBot: item.askedBot
        }
      }
    ]
  })
}
