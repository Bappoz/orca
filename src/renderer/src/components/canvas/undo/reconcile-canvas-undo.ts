import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import {
  CanvasItemDraftSchema,
  CanvasItemPatchSchema,
  type CanvasApplyReceipt,
  type CanvasItemPatch,
  type CanvasOp
} from '../../../../../shared/canvas/canvas-ops'
import {
  canvasCreateGeometry,
  type CanvasPlacementItem
} from '../../../../../shared/canvas/canvas-create-geometry'
import type { CanvasUndoAttempt } from './invert-canvas-ops'

function draftKey(value: unknown): string | undefined {
  const parsed = CanvasItemDraftSchema.safeParse(value)
  return parsed.success ? JSON.stringify(parsed.data) : undefined
}

function updateLanded(item: CanvasItem, patch: CanvasItemPatch): boolean {
  const fields = new Map(Object.entries(CanvasItemPatchSchema.parse(item)))
  return Object.entries(CanvasItemPatchSchema.parse(patch)).every(
    ([key, value]) => JSON.stringify(fields.get(key)) === JSON.stringify(value)
  )
}

function matchCreates(
  attempt: CanvasUndoAttempt,
  knownIds: ReadonlySet<string>,
  board: CanvasBoard
): CanvasItem[] | null {
  const creates = attempt.ops.filter((op) => op.op === 'create')
  if (!creates.length) {
    return []
  }
  const kinds = new Set(creates.map((op) => op.item.kind))
  const possible = board.items.filter(
    (item) => !knownIds.has(item.id) && item.author.kind === 'user' && kinds.has(item.kind)
  )
  if (!possible.length) {
    return []
  }
  if (possible.length !== creates.length) {
    return null
  }
  const candidates = new Map<string, CanvasItem[]>()
  for (const item of possible) {
    const key = draftKey(item)
    if (!key) {
      return null
    }
    const matches = candidates.get(key) ?? []
    matches.push(item)
    candidates.set(key, matches)
  }
  const adopted: CanvasItem[] = []
  const layout = new Map<string | symbol, CanvasPlacementItem>(
    attempt.pending.board.items.map((item) => [item.id, item])
  )
  for (const op of attempt.ops) {
    if (op.op === 'delete') {
      layout.delete(op.id)
    }
    if (op.op === 'update') {
      const item = layout.get(op.id)
      if (item) {
        const { x = item.x, y = item.y, w = item.w, h = item.h } = op.patch
        layout.set(op.id, { kind: item.kind, x, y, w, h })
      }
    }
    if (op.op !== 'create') {
      continue
    }
    const geometry = canvasCreateGeometry(op.item, layout)
    layout.set(Symbol(), { kind: op.item.kind, ...geometry })
    const key = draftKey({ ...op.item, ...geometry })
    const item = key && candidates.get(key)?.shift()
    if (!item) {
      return null
    }
    adopted.push(item)
  }
  return adopted
}

export function reconcileCanvasUndo(
  attempt: CanvasUndoAttempt,
  knownIds: ReadonlySet<string>,
  board: CanvasBoard
) {
  const created = matchCreates(attempt, knownIds, board)
  if (!created) {
    return 'failed'
  }
  const current = new Map(board.items.map((item) => [item.id, item]))
  const before = attempt.pending.board
  const ops: CanvasOp[] = []
  const receipt: CanvasApplyReceipt = { rev: board.rev, upserted: [...created], removed: [] }
  let landed = created.length > 0
  for (const op of attempt.ops) {
    if (op.op === 'create' && created.length) {
      continue
    }
    if (op.op === 'pin') {
      const previous = before.pins[op.nodeId] ?? null
      const position = board.pins[op.nodeId] ?? null
      if (position?.x === op.position?.x && position?.y === op.position?.y) {
        landed = true
        continue
      }
      if (position?.x !== previous?.x || position?.y !== previous?.y) {
        return 'skipped'
      }
    }
    if (op.op === 'update' || op.op === 'delete') {
      const item = current.get(op.id)
      if (op.op === 'update' && item?.rev === op.expectedRev + 1 && updateLanded(item, op.patch)) {
        receipt.upserted.push(item)
        landed = true
        continue
      }
      if (op.op === 'delete' && !item) {
        receipt.removed.push(op.id)
        landed = true
        continue
      }
    }
    ops.push(op)
  }
  return landed ? { attempt, ops, receipt } : undefined
}
