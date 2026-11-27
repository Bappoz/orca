import { translate } from '@/i18n/i18n'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { applyUserOps } from '../undo/apply-user-ops'
import { deleteWhiteboardOps } from './delete-whiteboard-ops'

/** Deletes the selected whiteboard items as one recorded batch; failures are toasted. */
export async function deleteWhiteboardSelection(
  boardId: string,
  selectedIds: readonly string[]
): Promise<void> {
  const items = useCanvasStore.getState().boardsById[boardId]?.items ?? []
  const ops = deleteWhiteboardOps(items, selectedIds)
  if (ops.length === 0) {
    return
  }
  await applyUserOps(boardId, ops).catch((error: unknown) =>
    reportCanvasFailure(error, translate('canvas.whiteboard.deleteFailed', 'Could not delete'))
  )
}
