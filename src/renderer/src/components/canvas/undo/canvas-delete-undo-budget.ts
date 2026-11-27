import { CanvasItemDraftSchema, type CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import {
  CANVAS_MAX_OPS_PER_APPLY,
  type CanvasBoard,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import { PAIRED_REQUEST_PARAMS_MAX_BYTES } from '../../../../../shared/remote-runtime/paired-request-budget'
import { invertCanvasOps } from './invert-canvas-ops'

// Undo can remap references to fresh ids; reserve space per operation for those replacements.
const UNDO_PARAMS_MAX_BYTES = PAIRED_REQUEST_PARAMS_MAX_BYTES - CANVAS_MAX_OPS_PER_APPLY * 128
const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).byteLength

export class InkEraseUndoBudget {
  private used: number
  private count = 0
  constructor(boardId: string) {
    this.used = bytes({ boardId, ops: [] })
  }

  admit(item: Extract<CanvasItem, { kind: 'ink' }>): boolean {
    const size =
      bytes({ op: 'create', item: CanvasItemDraftSchema.parse(item) }) + (this.count ? 1 : 0)
    if (this.used + size > UNDO_PARAMS_MAX_BYTES) {
      return false
    }
    this.used += size
    this.count++
    return true
  }
}

export function deleteUndoFits(board: CanvasBoard, ops: readonly CanvasOp[]): boolean {
  const upserted: CanvasItem[] = []
  const removed: string[] = []
  for (const op of ops) {
    if (op.op === 'update') {
      const item = board.items.find((entry) => entry.id === op.id)
      if (!item) {
        return false
      }
      upserted.push({ ...item, rev: item.rev + 1 })
    } else if (op.op === 'delete') {
      removed.push(op.id)
    } else {
      return false
    }
  }
  const inverse = invertCanvasOps(ops, board, { rev: board.rev + 1, upserted, removed })
  return (
    inverse !== null && bytes({ boardId: board.id, ops: inverse.undo }) <= UNDO_PARAMS_MAX_BYTES
  )
}
