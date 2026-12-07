import {
  CanvasItemDraftSchema,
  type CanvasItemDraft,
  type CanvasOp
} from '../../../../../shared/canvas/canvas-ops'
import {
  CANVAS_INITIAL_ITEM_REV,
  CANVAS_MAX_BOARD_INK_POINTS,
  CANVAS_MAX_ITEMS_PER_BOARD,
  CANVAS_MAX_OPS_PER_APPLY,
  type CanvasBoard,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import { PAIRED_REQUEST_PARAMS_MAX_BYTES } from '../../../../../shared/remote-runtime/paired-request-budget'
import { invertCanvasOps } from './invert-canvas-ops'

// Undo can remap references to fresh ids; reserve space per operation for those replacements.
const UNDO_PARAMS_MAX_BYTES = PAIRED_REQUEST_PARAMS_MAX_BYTES - CANVAS_MAX_OPS_PER_APPLY * 128
const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).byteLength
const PLACEHOLDER_DELETE_BYTES = bytes({
  op: 'delete',
  id: '00000000-0000-0000-0000-000000000000',
  expectedRev: CANVAS_INITIAL_ITEM_REV
})

type StrokeBudgetEntry = {
  ops: number
  originalDraftBytes: number
  forwardBytes: number
  undoBytes: number
  itemDelta: number
  inkPointsDelta: number
}

export class InkEraseUndoBudget {
  private readonly entries = new Map<string, StrokeBudgetEntry>()
  private ops = 0
  private forwardBytes: number
  private undoBytes: number
  private itemDelta = 0
  private inkPointsDelta = 0

  constructor(
    boardId: string,
    private readonly boardItemCount: number,
    private readonly boardInkPoints: number
  ) {
    const base = bytes({ boardId, ops: [] })
    this.forwardBytes = base
    this.undoBytes = base
  }

  admit(
    stroke: Extract<CanvasItem, { kind: 'ink' }>,
    drafts: readonly Extract<CanvasItemDraft, { kind: 'ink' }>[]
  ): 'ok' | 'ops' | 'board' | 'bytes' {
    const previous = this.entries.get(stroke.id)
    const originalDraftBytes =
      previous?.originalDraftBytes ??
      bytes({ op: 'create', item: CanvasItemDraftSchema.parse(stroke) })
    const deleteOpBytes = bytes({ op: 'delete', id: stroke.id, expectedRev: stroke.rev })
    const createOpsBytes = drafts.reduce((sum, item) => sum + bytes({ op: 'create', item }) + 1, 0)
    const entry: StrokeBudgetEntry = {
      ops: 1 + drafts.length,
      originalDraftBytes,
      forwardBytes: deleteOpBytes + 1 + createOpsBytes,
      undoBytes: originalDraftBytes + 1 + drafts.length * (PLACEHOLDER_DELETE_BYTES + 1),
      itemDelta: drafts.length - 1,
      inkPointsDelta:
        drafts.reduce((sum, item) => sum + item.points.length, 0) - stroke.points.length
    }
    const nextOps = this.ops - (previous?.ops ?? 0) + entry.ops
    const nextItemDelta = this.itemDelta - (previous?.itemDelta ?? 0) + entry.itemDelta
    const nextInkPointsDelta =
      this.inkPointsDelta - (previous?.inkPointsDelta ?? 0) + entry.inkPointsDelta
    if (
      this.boardItemCount + nextItemDelta > CANVAS_MAX_ITEMS_PER_BOARD ||
      this.boardInkPoints + nextInkPointsDelta > CANVAS_MAX_BOARD_INK_POINTS
    ) {
      return 'board'
    }
    if (nextOps > CANVAS_MAX_OPS_PER_APPLY) {
      return 'ops'
    }
    const nextForward = this.forwardBytes - (previous?.forwardBytes ?? 0) + entry.forwardBytes
    const nextUndo = this.undoBytes - (previous?.undoBytes ?? 0) + entry.undoBytes
    if (nextForward > UNDO_PARAMS_MAX_BYTES || nextUndo > UNDO_PARAMS_MAX_BYTES) {
      return 'bytes'
    }
    this.entries.set(stroke.id, entry)
    this.ops = nextOps
    this.forwardBytes = nextForward
    this.undoBytes = nextUndo
    this.itemDelta = nextItemDelta
    this.inkPointsDelta = nextInkPointsDelta
    return 'ok'
  }

  remove(id: string): void {
    const previous = this.entries.get(id)
    if (!previous) {
      return
    }
    this.entries.delete(id)
    this.ops -= previous.ops
    this.forwardBytes -= previous.forwardBytes
    this.undoBytes -= previous.undoBytes
    this.itemDelta -= previous.itemDelta
    this.inkPointsDelta -= previous.inkPointsDelta
  }
}

function syntheticCreatedInk(draft: CanvasItemDraft, index: number): CanvasItem | null {
  if (draft.kind !== 'ink') {
    return null
  }
  const author: CanvasItem['author'] = { kind: 'user' }
  return {
    id: `00000000-0000-0000-0000-${String(index).padStart(12, '0')}`,
    kind: 'ink',
    x: draft.x ?? 0,
    y: draft.y ?? 0,
    w: draft.w ?? 1,
    h: draft.h ?? 1,
    z: 0,
    frameId: draft.frameId ?? null,
    author,
    createdAt: 0,
    updatedAt: 0,
    rev: CANVAS_INITIAL_ITEM_REV,
    points: draft.points,
    ...(draft.stroke !== undefined ? { stroke: draft.stroke } : {}),
    ...(draft.strokeWidth !== undefined ? { strokeWidth: draft.strokeWidth } : {})
  }
}

export function deleteUndoFits(board: CanvasBoard, ops: readonly CanvasOp[]): boolean {
  const upserted: CanvasItem[] = []
  const removed: string[] = []
  let createdIndex = 0
  let itemCount = board.items.length
  let inkPoints = board.items.reduce(
    (sum, item) => sum + (item.kind === 'ink' ? item.points.length : 0),
    0
  )
  for (const op of ops) {
    if (op.op === 'update') {
      const item = board.items.find((entry) => entry.id === op.id)
      if (!item) {
        return false
      }
      upserted.push({ ...item, rev: item.rev + 1 })
    } else if (op.op === 'delete') {
      const item = board.items.find((entry) => entry.id === op.id)
      if (!item) {
        return false
      }
      itemCount--
      if (item.kind === 'ink') {
        inkPoints -= item.points.length
      }
      removed.push(op.id)
    } else if (op.op === 'create') {
      const created = syntheticCreatedInk(op.item, createdIndex++)
      if (!created) {
        return false
      }
      itemCount++
      if (created.kind === 'ink') {
        inkPoints += created.points.length
      }
      if (itemCount > CANVAS_MAX_ITEMS_PER_BOARD || inkPoints > CANVAS_MAX_BOARD_INK_POINTS) {
        return false
      }
      upserted.push(created)
    } else {
      return false
    }
  }
  if (bytes({ boardId: board.id, ops }) > UNDO_PARAMS_MAX_BYTES) {
    return false
  }
  const inverse = invertCanvasOps(ops, board, { rev: board.rev + 1, upserted, removed })
  return (
    inverse !== null && bytes({ boardId: board.id, ops: inverse.undo }) <= UNDO_PARAMS_MAX_BYTES
  )
}
