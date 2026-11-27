import { translate } from '@/i18n/i18n'
import { toast } from 'sonner'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { applyUserOps } from '../undo/apply-user-ops'
import { deleteWhiteboardOps } from './delete-whiteboard-ops'
import { deleteUndoFits } from '../undo/canvas-delete-undo-budget'

/** Deletes the selected whiteboard items as one recorded batch; failures are toasted. */
export async function deleteWhiteboardSelection(
  boardId: string,
  selectedIds: readonly string[]
): Promise<void> {
  const board = useCanvasStore.getState().boardsById[boardId]
  if (!board) {
    return
  }
  const ops = deleteWhiteboardOps(board.items, selectedIds)
  if (ops.length === 0) {
    return
  }
  if (!deleteUndoFits(board, ops)) {
    toast.info(
      translate(
        'canvas.undo.requestLimit',
        'This selection is too large to undo in one step. Select fewer items and try again.'
      )
    )
    return
  }
  await applyUserOps(boardId, ops).catch((error: unknown) =>
    reportCanvasFailure(error, translate('canvas.whiteboard.deleteFailed', 'Could not delete'))
  )
}
