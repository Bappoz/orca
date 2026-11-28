import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import {
  BoardClosedError,
  currentBoard,
  enqueueBoardWrite,
  sendBoardOps,
  type ActionContext
} from './board-write-queue'
import { storeBoardSource } from './apply-user-ops'
import { boardAliases, canvasUndoHistory, mergeBoardAliases } from './canvas-undo-history'
import { resumeCanvasUndo } from './resume-canvas-undo'
import {
  completeRedo,
  completeUndo,
  completeUndoPhaseOne,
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

async function applyUndoStep(
  boardId: string,
  step: CanvasUndoStep,
  board: CanvasBoard,
  context: ActionContext
): Promise<CanvasUndoStep | 'skipped' | 'failed' | 'partial'> {
  if (step.continuation) {
    return resumeCanvasUndo(boardId, step.continuation, context)
  }
  const materialized = materializeUndo(step, board, boardAliases(boardId))
  if ('skipped' in materialized) {
    return 'skipped'
  }
  const receipt = await sendBoardOps(boardId, materialized.ops, context)
  if (!materialized.followup) {
    return settle(boardId, completeUndo(materialized.pending, receipt))
  }
  const phaseOne = completeUndoPhaseOne(materialized.pending, receipt)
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
    { ops: followup.ops, pending: materialized.pending, receipt },
    context
  )
}

async function applyRedoStep(
  boardId: string,
  step: CanvasUndoStep,
  board: CanvasBoard,
  context: ActionContext
): Promise<CanvasUndoStep | 'skipped' | 'failed'> {
  const materialized = materializeRedo(step, board, boardAliases(boardId))
  if ('skipped' in materialized) {
    return 'skipped'
  }
  const receipt = await sendBoardOps(boardId, materialized.ops, context)
  return settle(boardId, completeRedo(materialized.pending, receipt))
}

async function runStep(
  boardId: string,
  direction: Direction,
  context: ActionContext
): Promise<void> {
  const found = currentBoard(boardId, storeBoardSource(boardId), context)
  const board = found instanceof Promise ? await found : found
  if (!board) {
    return
  }
  const step =
    direction === 'undo' ? canvasUndoHistory.popUndo(boardId) : canvasUndoHistory.popRedo(boardId)
  if (!step) {
    return
  }
  try {
    const outcome =
      direction === 'undo'
        ? await applyUndoStep(boardId, step, board, context)
        : await applyRedoStep(boardId, step, board, context)
    if (typeof outcome === 'string') {
      warn(direction, outcome)
    } else if (direction === 'undo') {
      canvasUndoHistory.pushRedo(boardId, outcome)
    } else {
      canvasUndoHistory.pushUndo(boardId, outcome)
    }
  } catch (error) {
    if (error instanceof BoardClosedError) {
      throw error
    }
    warn(direction, 'failed')
  }
}

/** A closed board cancels a queued undo or redo silently; a failed fetch toasts and leaves it retryable. */
async function run(boardId: string, direction: Direction): Promise<void> {
  try {
    await enqueueBoardWrite(boardId, false, (context) => runStep(boardId, direction, context))
  } catch (error) {
    if (!(error instanceof BoardClosedError)) {
      warn(direction, 'failed')
    }
  }
}

/** A step whose items changed since is dropped whole, so older steps stay reachable. */
export const undoBoard = (boardId: string): Promise<void> => run(boardId, 'undo')
export const redoBoard = (boardId: string): Promise<void> => run(boardId, 'redo')
