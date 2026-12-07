import { translate } from '@/i18n/i18n'
import type { Node } from '@xyflow/react'
import { toast } from 'sonner'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { applyUserOps } from '../undo/apply-user-ops'
import { deleteWhiteboardOps, deleteCanvasItemOps } from './delete-whiteboard-ops'
import { deleteUndoFits } from '../undo/canvas-delete-undo-budget'
import { isBrowserPinDetach } from '../../../../../shared/canvas/canvas-browser-source'
import { CANVAS_MAX_OPS_PER_APPLY } from '../../../../../shared/canvas/canvas-model'
import { useCanvasLivePane } from '../focus/canvas-live-pane'

/** Deletes the selected whiteboard items as one recorded batch; failures are toasted. */
export async function deleteWhiteboardSelection(
  boardId: string,
  selectedIds: readonly string[],
  live: readonly Node[] = []
): Promise<void> {
  return deleteSelection(boardId, selectedIds, live, deleteWhiteboardOps)
}

export async function deleteCanvasItemSelection(
  boardId: string,
  selectedIds: readonly string[],
  live: readonly Node[] = []
): Promise<void> {
  return deleteSelection(boardId, selectedIds, live, deleteCanvasItemOps)
}

async function deleteSelection(
  boardId: string,
  selectedIds: readonly string[],
  live: readonly Node[],
  build: typeof deleteWhiteboardOps,
  approvedPins: ReadonlySet<string> = new Set()
): Promise<void> {
  const board = useCanvasStore.getState().boardsById[boardId]
  if (!board) {
    return
  }
  const ops = build(board.items, selectedIds, live)
  if (ops.length === 0) {
    return
  }
  if (ops.length > CANVAS_MAX_OPS_PER_APPLY || !deleteUndoFits(board, ops)) {
    toast.info(
      translate(
        'canvas.undo.deleteLimit',
        'Too many items or attached comments to delete in one undoable step. Delete fewer items or remove some comment threads first.'
      )
    )
    return
  }
  const detachedPins = new Set(
    ops.flatMap((op) => (op.op === 'update' && isBrowserPinDetach(op.patch) ? [op.id] : []))
  )
  if ([...detachedPins].some((id) => !approvedPins.has(id))) {
    toast.warning(
      translate(
        'canvas.browser.deleteDetachesPins',
        'Deleting the browser item will detach {{count}} pins.',
        {
          count: detachedPins.size,
          defaultValue_one: 'Deleting the browser item will detach {{count}} pin.'
        }
      ),
      {
        action: {
          label: translate('canvas.browser.deleteWithPins', 'Delete browser item'),
          onClick: () => {
            if (useCanvasStore.getState().activeBoardId === boardId) {
              void deleteSelection(boardId, selectedIds, live, build, detachedPins)
            }
          }
        }
      }
    )
    return
  }
  const slot = useCanvasLivePane.getState()
  const pending = slot.pendingBrowser
  if (
    pending?.boardId === boardId &&
    ops.some((op) => op.op === 'delete' && op.id === pending.nodeId)
  ) {
    slot.cancelBrowser(boardId)
  }
  await applyUserOps(boardId, ops).catch((error: unknown) =>
    reportCanvasFailure(error, translate('canvas.whiteboard.deleteFailed', 'Could not delete'))
  )
}
