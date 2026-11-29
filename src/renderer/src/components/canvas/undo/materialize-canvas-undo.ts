import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { Node } from '@xyflow/react'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import {
  resolve,
  type CanvasUndoStep,
  type CanvasAliases,
  type Materialized
} from './invert-canvas-ops'
import { prepareMaterialization } from './prepare-canvas-undo'
import { rebaseCommentDetachGuards } from './recover-canvas-references'
import { prepareCanvasDeleteUndo } from './prepare-canvas-delete-undo'

export function materializeCanvasUndo(
  original: CanvasUndoStep,
  direction: 'undo' | 'redo',
  board: CanvasBoard,
  aliases: CanvasAliases,
  live: readonly Node[] = []
): Materialized {
  const step = rebaseCommentDetachGuards(original, direction, board, aliases)
  const ops = step[direction]
  const guards = (direction === 'undo' ? step.undoGuards : step.redoGuards) ?? []
  for (const guard of guards) {
    const target = resolve(guard.id, guard.rev, aliases)
    const item = board.items.find((entry) => entry.id === target.id)
    if (target.rev === null ? item !== undefined : item?.rev !== target.rev) {
      return { skipped: true }
    }
  }
  const result: CanvasOp[] = []
  for (const op of ops) {
    switch (op.op) {
      case 'update':
      case 'delete': {
        const guard = guards.find((entry) => entry.id === op.id && entry.rev !== null)
        if (!guard) {
          return { skipped: true }
        }
        const target = resolve(guard.id, guard.rev, aliases)
        if (target.rev === null) {
          return { skipped: true }
        }
        result.push({ ...op, id: target.id, expectedRev: target.rev })
        break
      }
      case 'create':
      case 'pin':
        result.push(op)
        break
      case 'comment-reply':
      case 'comment-resolve':
        return { skipped: true }
    }
  }
  const prepared = prepareCanvasDeleteUndo(step, direction, result, board, aliases, live)
  return prepareMaterialization(prepared.step, prepared.ops, board, aliases, direction)
}
