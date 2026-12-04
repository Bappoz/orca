import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { CanvasApplyReceipt, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { RUNTIME_RPC_QUEUE_OVERLOAD_CODE } from '../../../../../shared/remote-runtime/remote-runtime-client-error-classification'
import { errorCode } from '../state/canvas-failure'
import { storeBoardSource } from './apply-user-ops'
import {
  BoardClosedError,
  currentBoard,
  sendBoardOps,
  type ActionContext
} from './board-write-queue'
import { boardAliases, mergeBoardAliases, pushCanvasStep } from './canvas-undo-history'
import {
  completeUndo,
  completeRedo,
  remapRefs,
  resolve,
  type CanvasUndoStep,
  type Pending
} from './invert-canvas-ops'
import { canvasReferenceRecovery } from './recover-canvas-references'

export type UndoContinuation = {
  ops: CanvasOp[]
  pending: Pending
  receipt: CanvasApplyReceipt
  partial?: boolean
}

export function canvasUndoRefusal(error: unknown): 'permanent' | 'limit' | 'ambiguous' {
  switch (errorCode(error)) {
    case 'limit_exceeded':
      return 'limit'
    case 'runtime_timeout':
    case 'remote_runtime_unavailable':
    case 'runtime_unavailable':
    case 'runtime_manually_disconnected':
    case 'unauthorized':
    case RUNTIME_RPC_QUEUE_OVERLOAD_CODE:
    case 'invalid_runtime_response':
    case null:
      return 'ambiguous'
    default:
      return 'permanent'
  }
}

export function combineCanvasUndoReceipts(
  a: CanvasApplyReceipt,
  b: CanvasApplyReceipt
): CanvasApplyReceipt {
  return {
    rev: b.rev,
    upserted: [...a.upserted, ...b.upserted],
    removed: [...a.removed, ...b.removed]
  }
}

export async function resumeCanvasUndo(
  boardId: string,
  continuation: UndoContinuation,
  context: ActionContext
): Promise<CanvasUndoStep | 'partial'> {
  let remaining = continuation.ops
  let receipt = continuation.receipt
  let partial = continuation.partial === true
  const read = async (): Promise<CanvasBoard> => {
    const board = await currentBoard(boardId, storeBoardSource(boardId), context)
    if (!board) {
      throw new BoardClosedError()
    }
    return board
  }
  const recover = (ops: CanvasOp[], board: CanvasBoard): CanvasOp[] => {
    const aliases = boardAliases(boardId)
    const recovery = canvasReferenceRecovery(board, new Map(), aliases, () => {
      partial = true
    })
    return ops.flatMap((op): CanvasOp[] => {
      if (op.op !== 'update') {
        partial = true
        return []
      }
      const target = resolve(op.id, op.expectedRev, aliases)
      if (
        target.rev === null ||
        board.items.find((item) => item.id === target.id)?.rev !== target.rev
      ) {
        partial = true
        return []
      }
      return [
        recovery.recover(remapRefs({ ...op, id: target.id, expectedRev: target.rev }, aliases))
      ]
    })
  }
  try {
    const board = await read()
    remaining = recover(remaining, board)
    if (remaining.length) {
      try {
        receipt = combineCanvasUndoReceipts(
          receipt,
          await sendBoardOps(boardId, remaining, context, true, board)
        )
        remaining = []
      } catch (error) {
        if (canvasUndoRefusal(error) === 'ambiguous') {
          throw error
        }
      }
    }
    // The rejected batch was atomic; isolate permanent refusals so other connections can finish.
    while (remaining.length) {
      const latest = await read()
      const ops = recover([remaining[0]], latest)
      if (ops.length) {
        try {
          receipt = combineCanvasUndoReceipts(
            receipt,
            await sendBoardOps(boardId, ops, context, true, latest)
          )
        } catch (error) {
          if (canvasUndoRefusal(error) === 'ambiguous') {
            throw error
          }
          partial = true
        }
      }
      remaining = remaining.slice(1)
    }
  } catch (error) {
    if (
      context.isOpen() &&
      !(error instanceof BoardClosedError) &&
      canvasUndoRefusal(error) === 'ambiguous'
    ) {
      pushCanvasStep(boardId, continuation.pending.direction, {
        ...continuation.pending.step,
        continuation: { ...continuation, ops: remaining, receipt, partial }
      })
    }
    throw error
  }
  const finish = continuation.pending.direction === 'undo' ? completeUndo : completeRedo
  const completion = finish(continuation.pending, receipt, {
    rev: receipt.rev,
    upserted: [],
    removed: []
  })
  if (!completion) {
    return 'partial'
  }
  mergeBoardAliases(boardId, completion.aliases)
  return partial || completion.failed ? 'partial' : completion.step
}
