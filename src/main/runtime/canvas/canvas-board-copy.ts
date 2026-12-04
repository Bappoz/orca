import type { CanvasAnchor, CanvasBoard, CanvasItem } from '../../../shared/canvas/canvas-model'
import { CanvasError } from './canvas-error'

export function copyCanvasBoard(
  source: CanvasBoard,
  name: string,
  now: number,
  newId: (prefix: 'cb_' | 'ci_') => string
): CanvasBoard {
  const ids = new Map(source.items.map((item) => [item.id, newId('ci_')]))
  const relink = (anchor: CanvasAnchor): CanvasAnchor =>
    'itemId' in anchor ? { itemId: ids.get(anchor.itemId) ?? anchor.itemId } : anchor
  const items = source.items.map((item): CanvasItem => {
    const copied = {
      ...item,
      id: ids.get(item.id) ?? item.id,
      frameId: item.frameId ? (ids.get(item.frameId) ?? item.frameId) : null,
      updatedAt: now,
      rev: 1
    }
    if (copied.kind === 'comment') {
      return {
        ...copied,
        ...(copied.attachedTo
          ? { attachedTo: ids.get(copied.attachedTo) ?? copied.attachedTo }
          : {}),
        ...(copied.pageRef
          ? {
              pageRef: {
                ...copied.pageRef,
                itemId: ids.get(copied.pageRef.itemId) ?? copied.pageRef.itemId
              }
            }
          : {})
      }
    }
    return copied.kind === 'arrow'
      ? { ...copied, from: relink(copied.from), to: relink(copied.to) }
      : copied
  })
  return {
    ...source,
    id: newId('cb_'),
    name,
    createdAt: now,
    updatedAt: now,
    rev: 1,
    items
  }
}

export function assertCanvasBoardRevision(board: CanvasBoard, expected: number): void {
  if (board.rev !== expected) {
    throw new CanvasError(
      'stale_rev',
      `Board ${board.id} changed since it was read (rev ${board.rev}, not ${expected}).`,
      { boardId: board.id, rev: board.rev }
    )
  }
}
