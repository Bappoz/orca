import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasBoardFrame } from '../../../../../shared/canvas/canvas-ops'

/** Folds one `canvas.subscribe` frame into the board the view holds; null means none to show. */
export function applyCanvasBoardFrame(
  board: CanvasBoard | null,
  frame: CanvasBoardFrame
): CanvasBoard | null {
  switch (frame.type) {
    case 'snapshot':
      return frame.board
    case 'deleted':
      return null
    case 'changes': {
      // A diff needs its base; a replayed or reordered frame must not move the board backwards.
      if (!board || frame.rev <= board.rev) {
        return board
      }
      const removed = new Set([...frame.removed, ...frame.upserted.map((item) => item.id)])
      const items = [...board.items.filter((item) => !removed.has(item.id)), ...frame.upserted]
      return { ...board, ...frame.meta, rev: frame.rev, items }
    }
    case 'end':
      return board
  }
  // A frame type from a newer runtime leaves the board as it is.
  return board
}
