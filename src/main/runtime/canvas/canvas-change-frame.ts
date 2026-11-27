import type { CanvasBoard } from '../../../shared/canvas/canvas-model'
import type { CanvasApplyResult, CanvasBoardFrame } from '../../../shared/canvas/canvas-ops'

function boardMeta(board: CanvasBoard): Omit<CanvasBoard, 'items'> {
  const { items: _items, ...meta } = board
  return meta
}

export function canvasApplyFrame(before: CanvasBoard, result: CanvasApplyResult): CanvasBoardFrame {
  const after = result.board
  const changedMeta = after.pins !== before.pins || after.schemaVersion !== before.schemaVersion
  return {
    type: 'changes',
    rev: after.rev,
    upserted: result.upserted,
    removed: result.removed,
    ...(changedMeta ? { meta: boardMeta(after) } : {})
  }
}

export function canvasMetaFrame(board: CanvasBoard): CanvasBoardFrame {
  return { type: 'changes', rev: board.rev, upserted: [], removed: [], meta: boardMeta(board) }
}
