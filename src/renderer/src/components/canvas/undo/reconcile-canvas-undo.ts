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

export function reconcileCanvasUndo(attempt: CanvasUndoAttempt, board: CanvasBoard) {
  const before = attempt.pending.board
  const existing = new Map(before.items.map((item) => [item.id, item]))
  const current = new Map(board.items.map((item) => [item.id, item]))
  const candidates = new Map<string, CanvasItem[]>()
  if (attempt.ops.some((op) => op.op === 'create')) {
    for (const item of board.items) {
      const key = !existing.has(item.id) && draftKey(item)
      if (key) {
        const matches = candidates.get(key) ?? []
        matches.push(item)
        candidates.set(key, matches)
      }
    }
  }
  const adopted = new Map<number, CanvasItem>()
  const layout = new Map<string | symbol, CanvasPlacementItem>(existing)
  for (const [index, op] of attempt.ops.entries()) {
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
    const matches = key ? candidates.get(key) : undefined
    if (matches && matches.length > 1) {
      return 'failed'
    }
    const item = matches?.pop()
    if (item) {
      adopted.set(index, item)
    }
  }

  const ops: CanvasOp[] = []
  const observed: CanvasApplyReceipt = { rev: board.rev, upserted: [], removed: [] }
  for (const [index, op] of attempt.ops.entries()) {
    if (adopted.has(index)) {
      continue
    }
    if (op.op === 'pin') {
      const previous = before.pins[op.nodeId] ?? null
      const position = board.pins[op.nodeId] ?? null
      if (position?.x === op.position?.x && position?.y === op.position?.y) {
        continue
      }
      if (position?.x !== previous?.x || position?.y !== previous?.y) {
        return 'skipped'
      }
    }
    // A matched create is evidence that the original atomic batch may already have run.
    if (adopted.size && (op.op === 'update' || op.op === 'delete')) {
      const item = current.get(op.id)
      if (op.op === 'update' && item?.rev === op.expectedRev + 1 && updateLanded(item, op.patch)) {
        observed.upserted.push(item)
        continue
      }
      if (op.op === 'delete' && !item) {
        observed.removed.push(op.id)
        continue
      }
    }
    ops.push(op)
  }
  return {
    ops,
    receipt(sent?: CanvasApplyReceipt): CanvasApplyReceipt {
      const upserted = sent?.upserted ?? []
      const created = upserted.filter((item) => !existing.has(item.id))
      let index = 0
      return {
        rev: sent?.rev ?? observed.rev,
        upserted: [
          ...attempt.ops.flatMap((op, opIndex) => {
            const item = op.op === 'create' ? (adopted.get(opIndex) ?? created[index++]) : undefined
            return item ? [item] : []
          }),
          ...observed.upserted,
          ...upserted.filter((item) => existing.has(item.id))
        ],
        removed: [...observed.removed, ...(sent?.removed ?? [])]
      }
    }
  }
}
