import type { Node } from '@xyflow/react'
import { isBrowserPinDetach } from '../../../../../shared/canvas/canvas-browser-source'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { deleteCanvasItemOps } from '../whiteboard/delete-whiteboard-ops'
import {
  invertCanvasOps,
  resolve,
  remapRefs,
  aliasKey,
  type CanvasUndoStep,
  type CanvasAliases
} from './invert-canvas-ops'

/** Inverse-of-create deletes can acquire comments after their original write. */
export function prepareCanvasDeleteUndo(
  step: CanvasUndoStep,
  direction: 'undo' | 'redo',
  ops: CanvasOp[],
  board: CanvasBoard,
  aliases: CanvasAliases,
  live: readonly Node[]
): { step: CanvasUndoStep; ops: CanvasOp[] } {
  const deletes = ops.flatMap((op) => (op.op === 'delete' ? [op.id] : []))
  if (!deletes.length) {
    return { step, ops }
  }
  const written = new Set(ops.flatMap((op) => ('id' in op ? [op.id] : [])))
  const releases = deleteCanvasItemOps(board.items, deletes, live).filter(
    (op): op is Extract<CanvasOp, { op: 'update' }> => op.op === 'update' && !written.has(op.id)
  )
  const detachedPins = releases.filter((op) => isBrowserPinDetach(op.patch))
  const added = releases.filter((op) => !isBrowserPinDetach(op.patch))
  if (!added.length) {
    return { step, ops: [...ops, ...detachedPins] }
  }
  const inverse = invertCanvasOps(added, board, {
    rev: board.rev + 1,
    removed: [],
    upserted: added.flatMap((op) => {
      const item = op.op === 'update' ? board.items.find((entry) => entry.id === op.id) : undefined
      return item ? [{ ...item, rev: item.rev + 1 }] : []
    })
  })
  if (!inverse) {
    throw new Error('Could not preserve canvas delete references')
  }
  const canonical = new Map(
    step[direction].flatMap((op) =>
      op.op === 'delete'
        ? [[aliasKey(resolve(op.id, null, aliases).id, null), { id: op.id, rev: 1 }] as const]
        : []
    )
  )
  const restoring = inverse.undo.map((op) => remapRefs(op, canonical))
  const opposite = direction === 'undo' ? 'redo' : 'undo'
  const augmented = {
    ...step,
    [direction]: [...added, ...step[direction]],
    [opposite]: [...step[opposite], ...restoring],
    undoGuards: [...(step.undoGuards ?? []), ...(inverse.redoGuards ?? [])],
    redoGuards: [...(step.redoGuards ?? []), ...(inverse.redoGuards ?? [])]
  }
  return { step: augmented, ops: [...added, ...ops, ...detachedPins] }
}
