import type { CanvasApplyReceipt, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import {
  currentBoard,
  enqueueBoardWrite,
  sendBoardOps,
  type BoardSource
} from './board-write-queue'
import { canvasUndoHistory } from './canvas-undo-history'
import { invertCanvasOps } from './invert-canvas-ops'

/** Queues a user write and records its inverse; a rejection reaches the caller unrecorded.
 *  `before` is the host's board: a snapshot is fetched when the stream is behind, never waited for. */
export function applyAndRecord(
  boardId: string,
  ops: CanvasOp[],
  source: BoardSource,
  target?: { runtimeId: string; signal: AbortSignal }
): Promise<CanvasApplyReceipt> {
  return enqueueBoardWrite(boardId, true, async (context) => {
    const found = currentBoard(boardId, source, context)
    const before = found instanceof Promise ? await found : found
    target?.signal.throwIfAborted()
    const receipt = await (target
      ? sendBoardOps(boardId, ops, context, true, target.runtimeId)
      : sendBoardOps(boardId, ops, context))
    const step = before ? invertCanvasOps(ops, before, receipt) : null
    if (step) {
      canvasUndoHistory.push(boardId, step)
    }
    return receipt
  })
}
