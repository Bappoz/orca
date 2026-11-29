import { translate } from '@/i18n/i18n'
import type { Node } from '@xyflow/react'
import type { CanvasOp, CanvasApplyReceipt } from '../../../../../shared/canvas/canvas-ops'
import { useCanvasStore, reportCanvasFailure } from '../state/canvas-store'
import { applyUserOps } from '../undo/apply-user-ops'
import { useNoteDraftStore } from '../whiteboard/note-draft-store'
import { arrowEndpointNodes } from '../arrows/arrow-nodes'
import { useCommentViewStore } from './comment-view-store'

function adoptReceipt(boardId: string, receipt: CanvasApplyReceipt): void {
  if (useCanvasStore.getState().boardsById[boardId]) {
    useCanvasStore.getState().applyFrame(boardId, { type: 'changes', ...receipt })
  }
}

export function beginComment(
  boardId: string,
  point: { x: number; y: number },
  targetId?: string,
  live: readonly Node[] = []
): void {
  const board = useCanvasStore.getState().boardsById[boardId]
  if (!board || useCommentViewStore.getState().composers[boardId]) {
    return
  }
  const target = targetId ? arrowEndpointNodes(board.items, live).get(targetId) : undefined
  useCommentViewStore.getState().setComposer(boardId, {
    point: target ? { x: target.box.x + target.box.w, y: target.box.y } : point,
    ...(target ? { attachedTo: targetId } : {}),
    text: '',
    saving: false
  })
}

export async function submitComment(boardId: string): Promise<void> {
  const draft = useCommentViewStore.getState().composers[boardId]
  if (!draft || draft.saving || !draft.text.trim()) {
    return
  }
  const view = useCommentViewStore.getState()
  view.patchComposer(boardId, { saving: true })
  try {
    const targetExists =
      draft.attachedTo &&
      useCanvasStore
        .getState()
        .boardsById[boardId]?.items.some((item) => item.id === draft.attachedTo)
    const receipt = await applyUserOps(boardId, [
      {
        op: 'create',
        item: {
          kind: 'comment',
          body: draft.text.trim(),
          ...draft.point,
          ...(targetExists ? { attachedTo: draft.attachedTo } : {})
        }
      }
    ])
    adoptReceipt(boardId, receipt)
    const pin = receipt.upserted.find((item) => item.kind === 'comment')
    const current = useCommentViewStore.getState().composers[boardId]
    if (current?.text === draft.text) {
      view.setComposer(boardId, null)
    } else {
      view.patchComposer(boardId, { saving: false })
    }
    if (pin) {
      view.openThread(boardId, pin.id)
    }
    if (useCanvasStore.getState().activeBoardId === boardId) {
      useCanvasStore.setState({ ...(pin ? { pendingSelectId: pin.id } : {}), activeTool: 'select' })
    }
  } catch (error) {
    view.patchComposer(boardId, { saving: false })
    reportCanvasFailure(
      error,
      translate('canvas.comment.createFailed', 'Could not add the comment.')
    )
  }
}

export async function replyToComment(boardId: string, itemId: string): Promise<void> {
  const drafts = useNoteDraftStore.getState()
  const draft = drafts.draftsByBoardId[boardId]?.[itemId]
  const key = JSON.stringify([boardId, itemId])
  const view = useCommentViewStore.getState()
  if (!draft || draft.saving || !draft.text.trim() || view.pending[key]) {
    return
  }
  view.setPending(key, true)
  drafts.patch(boardId, itemId, { saving: true })
  try {
    const receipt = await applyUserOps(boardId, [
      { op: 'comment-reply', id: itemId, body: draft.text.trim() }
    ])
    adoptReceipt(boardId, receipt)
    const current = useNoteDraftStore.getState().draftsByBoardId[boardId]?.[itemId]
    drafts.patch(boardId, itemId, {
      saving: false,
      ...(current?.text === draft.text ? { text: '' } : {})
    })
  } catch (error) {
    drafts.patch(boardId, itemId, { saving: false })
    reportCanvasFailure(error, translate('canvas.comment.replyFailed', 'Could not send the reply.'))
  }
  view.setPending(key, false)
}

export async function changeComment(
  boardId: string,
  itemId: string,
  action: 'resolve' | 'reopen' | 'delete'
): Promise<void> {
  const view = useCommentViewStore.getState()
  const key = JSON.stringify([boardId, itemId])
  if (view.pending[key]) {
    return
  }
  view.setPending(key, true)
  try {
    const store = useCanvasStore.getState()
    const board = store.staleBoardIds[boardId]
      ? await store.refreshBoardSnapshot(boardId)
      : store.boardsById[boardId]
    const item = board?.items.find((entry) => entry.id === itemId)
    if (item?.kind === 'comment' && !item.locked) {
      const op: CanvasOp =
        action === 'delete'
          ? { op: 'delete', id: itemId, expectedRev: item.rev }
          : { op: 'comment-resolve', id: itemId, resolved: action === 'resolve' }
      adoptReceipt(boardId, await applyUserOps(boardId, [op]))
      if (
        (action === 'delete' || action === 'resolve') &&
        useCommentViewStore.getState().openByBoardId[boardId] === itemId
      ) {
        view.openThread(boardId, null)
      }
      if (action === 'delete') {
        useNoteDraftStore.getState().close(boardId, itemId)
      }
    }
  } catch (error) {
    reportCanvasFailure(
      error,
      translate('canvas.comment.changeFailed', 'Could not change the thread.')
    )
  }
  view.setPending(key, false)
}
