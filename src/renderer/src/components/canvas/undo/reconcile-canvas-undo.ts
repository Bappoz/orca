import {
  CANVAS_INITIAL_ITEM_REV,
  type CanvasBoard,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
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
import { wasCreatedInCanvasWindow } from '../state/canvas-created-items'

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
  const kinds = new Set<CanvasItem['kind']>(creates.map((op) => op.item.kind))
  const possible = board.items.filter(
    (item) =>
      item.author.kind === 'user' &&
      kinds.has(item.kind) &&
      !knownIds.has(item.id) &&
      !wasCreatedInCanvasWindow(board.id, item.id)
  )
  if (!possible.length) {
    return []
  }
  const candidates = new Map<string, CanvasItem[]>()
  const drafts: string[] = []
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
    if (!key) {
      return null
    }
    drafts.push(key)
    candidates.set(key, [])
  }
  let matched = 0
  for (const item of possible) {
    const key = draftKey(item)
    const matches = key ? candidates.get(key) : undefined
    if (matches) {
      matches.push(item)
      matched++
    } else if (item.rev > CANVAS_INITIAL_ITEM_REV || attempt.editedRestores?.has(item.id)) {
      return null
    }
  }
  if (!matched) {
    return []
  }
  if (matched !== drafts.length) {
    return null
  }
  const adopted: CanvasItem[] = []
  for (const key of drafts) {
    const item = candidates.get(key)?.shift()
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
