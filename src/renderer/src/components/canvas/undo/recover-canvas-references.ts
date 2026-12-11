import type {
  CanvasAnchor,
  CanvasBoard,
  CanvasItemKind
} from '../../../../../shared/canvas/canvas-model'
import type {
  CanvasItemDraft,
  CanvasItemPatch,
  CanvasOp
} from '../../../../../shared/canvas/canvas-ops'
import { resolveArrow, type ArrowBox } from '../arrows/arrow-geometry'
import {
  resolve,
  resolveGuard,
  remapPatch,
  type CanvasAliases,
  type CanvasUndoStep
} from './invert-canvas-ops'

/** Thread-only writes must not invalidate restoring a deleted target. */
export function rebaseCommentDetachGuards(
  original: CanvasUndoStep,
  direction: 'undo' | 'redo',
  board: CanvasBoard,
  aliases: CanvasAliases
): CanvasUndoStep {
  let step = original
  const allOps = [...original.undo, ...original.redo]
  const deleted = new Set(allOps.flatMap((op) => (op.op === 'delete' ? [op.id] : [])))
  for (const restore of allOps) {
    // A pin lets go of its deleted target; a free comment lets go of its deleted frame.
    const key = (['attachedTo', 'frameId'] as const).find((field) => {
      const target = restore.op === 'update' ? restore.patch[field] : undefined
      return typeof target === 'string' && deleted.has(target)
    })
    if (restore.op !== 'update' || !key) {
      continue
    }
    const detach = allOps.find(
      (op) => op.op === 'update' && op.id === restore.id && op.patch[key] === null
    )
    if (!detach || detach.op !== 'update') {
      continue
    }
    const guards = direction === 'undo' ? step.undoGuards : step.redoGuards
    const guard = guards?.find((entry) => entry.id === restore.id)
    if (!guard || guard.rev === null) {
      continue
    }
    const target = resolveGuard(guard, aliases)
    const item = board.items.find((entry) => entry.id === target.id)
    if (item?.rev === target.rev) {
      continue
    }
    const expected = remapPatch(
      original[direction].includes(restore) ? detach.patch : restore.patch,
      aliases
    )
    const unchanged =
      item?.kind === 'comment' &&
      Object.keys(expected).every((key) => ['attachedTo', 'x', 'y', 'frameId'].includes(key)) &&
      (expected.attachedTo === undefined || item.attachedTo === expected.attachedTo) &&
      (expected.x === undefined || item.x === expected.x) &&
      (expected.y === undefined || item.y === expected.y) &&
      (expected.frameId === undefined || item.frameId === expected.frameId)
    const ops = (entries: CanvasOp[]): CanvasOp[] =>
      entries.flatMap((op) => {
        if (op.op !== 'update' || op.id !== restore.id) {
          return [op]
        }
        return unchanged ? [{ ...op, id: item.id, expectedRev: item.rev }] : []
      })
    const repairGuards = (entries: CanvasUndoStep['undoGuards']) =>
      entries?.flatMap((entry) => {
        if (entry.id !== restore.id) {
          return [entry]
        }
        return unchanged ? [{ id: item.id, rev: item.rev }] : []
      })
    step = {
      ...step,
      undo: ops(step.undo),
      redo: ops(step.redo),
      undoGuards: repairGuards(step.undoGuards),
      redoGuards: repairGuards(step.redoGuards)
    }
  }
  return step
}

export function canvasReferenceRecovery(
  board: CanvasBoard,
  restored: ReadonlyMap<string, CanvasItemDraft>,
  aliases: CanvasAliases,
  onLoss?: () => void
) {
  const targets = new Map<string, { kind: CanvasItemKind }>(
    board.items.map((item) => [item.id, item])
  )
  const draftIds = new Map([...restored].map(([id, item]) => [item, id]))
  const items = new Map(board.items.map((item) => [item.id, item]))
  const boxes = new Map<string, ArrowBox>()
  for (const [id, item] of [...board.items.map((item) => [item.id, item] as const), ...restored]) {
    targets.set(id, item)
    // A pane's saved box is approximate (its live node may sit elsewhere) but beats a stub at the origin.
    if (item.kind !== 'arrow') {
      boxes.set(id, {
        x: item.x ?? 0,
        y: item.y ?? 0,
        w: item.w ?? 1,
        h: item.h ?? 1,
        shape: item.kind === 'shape' ? item.shape : undefined
      })
    }
  }
  const remap = (anchor: CanvasAnchor): CanvasAnchor =>
    'itemId' in anchor && !restored.has(anchor.itemId)
      ? { itemId: resolve(anchor.itemId, null, aliases).id }
      : anchor
  const valid = (
    id: string,
    key: 'frameId' | 'from' | 'to' | 'attachedTo',
    selfId?: string
  ): boolean => {
    const mapped = remap({ itemId: id })
    if (!('itemId' in mapped) || mapped.itemId === selfId) {
      return false
    }
    const target = targets.get(mapped.itemId)
    return (
      !!target &&
      (key === 'frameId'
        ? target.kind === 'frame'
        : target.kind !== 'arrow' && target.kind !== 'comment')
    )
  }
  const points = (from: CanvasAnchor, to: CanvasAnchor) =>
    resolveArrow(remap(from), remap(to), boxes) ?? { from: { x: 0, y: 0 }, to: { x: 32, y: 0 } }
  return {
    points,
    recover(op: CanvasOp): CanvasOp {
      if (op.op !== 'create' && op.op !== 'update') {
        return op
      }
      const item = op.op === 'create' ? op.item : items.get(op.id)
      const fields: {
        frameId?: string | null
        attachedTo?: string | null
        from?: CanvasAnchor
        to?: CanvasAnchor
      } =
        op.op === 'create'
          ? op.item.kind === 'arrow'
            ? op.item
            : { frameId: op.item.frameId }
          : op.patch
      const selfId = op.op === 'create' ? draftIds.get(op.item) : op.id
      const repaired: Pick<CanvasItemPatch, 'frameId' | 'from' | 'to' | 'attachedTo'> = {}
      if (fields.frameId && !valid(fields.frameId, 'frameId', selfId)) {
        repaired.frameId = null
      }
      if (fields.attachedTo && !valid(fields.attachedTo, 'attachedTo', selfId)) {
        repaired.attachedTo = null
      }
      if (item?.kind === 'arrow') {
        const frozen = points(fields.from ?? item.from, fields.to ?? item.to)
        for (const key of ['from', 'to'] as const) {
          const anchor = fields[key]
          if (anchor && 'itemId' in anchor && !valid(anchor.itemId, key, selfId)) {
            // An end already frozen on the board (e.g. by the first write) stays where it last was.
            const last = op.op === 'update' ? item[key] : undefined
            repaired[key] = last && !('itemId' in last) ? last : frozen[key]
          }
        }
      }
      if (Object.keys(repaired).length === 0) {
        return op
      }
      onLoss?.()
      return op.op === 'create'
        ? { ...op, item: { ...op.item, ...repaired } }
        : { ...op, patch: { ...op.patch, ...repaired } }
    }
  }
}
