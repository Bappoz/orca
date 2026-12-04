import type { Node } from '@xyflow/react'
import { completeCanvasPhaseOne } from './complete-canvas-undo'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import {
  CANVAS_MAX_OPS_PER_APPLY,
  type CanvasBoard
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasApplyReceipt } from '../../../../../shared/canvas/canvas-ops'
import { useCanvasStore } from '../state/canvas-store'
import {
  BoardClosedError,
  currentBoard,
  enqueueBoardWrite,
  sendBoardOps,
  type ActionContext
} from './board-write-queue'
import { storeBoardSource } from './apply-user-ops'
import {
  boardAliases,
  canvasUndoHistory,
  mergeBoardAliases,
  pushCanvasStep
} from './canvas-undo-history'
import {
  canvasUndoRefusal,
  combineCanvasUndoReceipts,
  resumeCanvasUndo
} from './resume-canvas-undo'
import { reconcileCanvasUndo } from './reconcile-canvas-undo'
import {
  completeRedo,
  completeUndo,
  materializeRedo,
  materializeUndo,
  type CanvasUndoStep,
  type Completion
} from './invert-canvas-ops'

type Direction = 'undo' | 'redo'

function warn(direction: Direction, reason: 'skipped' | 'failed' | 'partial'): void {
  if (reason === 'partial') {
    toast.error(
      translate(
        'canvas.undo.partial',
        'Items were restored, but some connections could not be restored.'
      )
    )
    return
  }
  if (direction === 'undo') {
    toast.error(
      reason === 'skipped'
        ? translate(
            'canvas.undo.undoSkipped',
            'Not undone: those items changed since. Nothing was changed.'
          )
        : translate('canvas.undo.undoFailed', 'Could not undo that change.')
    )
    return
  }
  toast.error(
    reason === 'skipped'
      ? translate(
          'canvas.undo.redoSkipped',
          'Not redone: those items changed since. Nothing was changed.'
        )
      : translate('canvas.undo.redoFailed', 'Could not redo that change.')
  )
}

/** Aliases survive even a failed completion: older steps may still point at re-created ids. */
function settle(boardId: string, completion: Completion | null): CanvasUndoStep | 'failed' {
  if (!completion) {
    return 'failed'
  }
  mergeBoardAliases(boardId, completion.aliases)
  return completion.failed ? 'failed' : completion.step
}

async function applyStep(
  boardId: string,
  step: CanvasUndoStep,
  board: CanvasBoard,
  context: ActionContext,
  direction: Direction,
  live: readonly Node[]
): Promise<CanvasUndoStep | 'skipped' | 'failed' | 'partial'> {
  const { retry, ...logicalStep } = step
  if (step.continuation) {
    return resumeCanvasUndo(boardId, step.continuation, context)
  }
  const reconciled = retry && reconcileCanvasUndo(retry.attempt, retry.knownIds, board)
  if (typeof reconciled === 'string') {
    return reconciled
  }
  const materialized =
    reconciled?.attempt ??
    (direction === 'undo'
      ? materializeUndo(logicalStep, board, boardAliases(boardId), live)
      : materializeRedo(logicalStep, board, boardAliases(boardId), live))
  if ('skipped' in materialized) {
    return 'skipped'
  }
  if (materialized.ops.length > CANVAS_MAX_OPS_PER_APPLY) {
    return 'failed'
  }
  const ops = reconciled?.ops ?? materialized.ops
  let receipt: CanvasApplyReceipt = reconciled?.receipt ?? {
    rev: board.rev,
    upserted: [],
    removed: []
  }
  try {
    if (ops.length) {
      receipt = combineCanvasUndoReceipts(
        receipt,
        await sendBoardOps(boardId, ops, context, false, board)
      )
    }
  } catch (error) {
    if (!context.isOpen()) {
      throw new BoardClosedError()
    }
    const refusal = canvasUndoRefusal(error)
    if (refusal === 'ambiguous') {
      pushCanvasStep(boardId, direction, {
        ...logicalStep,
        retry: {
          attempt: { ...materialized, editedRestores: retry?.attempt.editedRestores },
          knownIds: retry?.knownIds ?? new Set(board.items.map((item) => item.id))
        }
      })
    } else if (refusal === 'limit' && ops.some((op) => op.op === 'create')) {
      pushCanvasStep(boardId, direction, step)
    }
    return 'failed'
  }
  if (!materialized.followup) {
    const outcome = settle(
      boardId,
      direction === 'undo'
        ? completeUndo(materialized.pending, receipt)
        : completeRedo(materialized.pending, receipt)
    )
    if (outcome !== 'failed' && materialized.partial) {
      warn(direction, 'partial')
    }
    return outcome
  }
  const phaseOne = completeCanvasPhaseOne(materialized.pending, receipt)
  if (!phaseOne) {
    return 'partial'
  }
  mergeBoardAliases(boardId, phaseOne.aliases)
  if (phaseOne.failed) {
    return 'partial'
  }
  const followup = materialized.followup(boardAliases(boardId))
  if ('skipped' in followup) {
    return 'partial'
  }
  return resumeCanvasUndo(
    boardId,
    { ops: followup.ops, pending: materialized.pending, receipt, partial: materialized.partial },
    context
  )
}

async function runStep(
  boardId: string,
  direction: Direction,
  context: ActionContext,
  live: readonly Node[]
): Promise<void> {
  const found = currentBoard(boardId, storeBoardSource(boardId), context)
  const board = found instanceof Promise ? await found : found
  if (!board) {
    return
  }
  const queued =
    direction === 'undo' ? canvasUndoHistory.popUndo(boardId) : canvasUndoHistory.popRedo(boardId)
  if (!queued) {
    return
  }
  try {
    let latest = board
    if (queued.retry) {
      try {
        latest = await useCanvasStore
          .getState()
          .refreshBoardSnapshot(boardId, queued.retry.attempt.pending.board.rev, { fresh: true })
      } catch (error) {
        if (context.isOpen()) {
          pushCanvasStep(boardId, direction, queued)
        }
        throw error
      }
      if (!context.isOpen()) {
        throw new BoardClosedError()
      }
    }
    const outcome = await applyStep(boardId, queued, latest, context, direction, live)
    if (typeof outcome === 'string') {
      warn(direction, outcome)
    } else {
      pushCanvasStep(boardId, direction === 'undo' ? 'redo' : 'undo', outcome)
    }
  } catch (error) {
    if (context.isOpen() && !(error instanceof BoardClosedError)) {
      warn(direction, 'failed')
    }
  }
}

/** A closed board cancels a queued undo or redo silently; a failed fetch toasts and leaves it retryable. */
async function run(boardId: string, direction: Direction, live: readonly Node[]): Promise<void> {
  try {
    await enqueueBoardWrite(boardId, false, (context) => runStep(boardId, direction, context, live))
  } catch (error) {
    if (!(error instanceof BoardClosedError)) {
      warn(direction, 'failed')
    }
  }
}

/** Changed targets invalidate a step; changed comment detachments are handled independently. */
export const undoBoard = (boardId: string, live: readonly Node[] = []): Promise<void> =>
  run(boardId, 'undo', live)
export const redoBoard = (boardId: string, live: readonly Node[] = []): Promise<void> =>
  run(boardId, 'redo', live)
