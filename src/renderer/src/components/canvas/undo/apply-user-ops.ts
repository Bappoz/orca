import type { CanvasApplyReceipt, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { useCanvasStore } from '../state/canvas-store'
import type { BoardSource } from './board-write-queue'
import { applyAndRecord } from './record-user-ops'

export function storeBoardSource(boardId: string): BoardSource {
  return {
    read: () => useCanvasStore.getState().boardsById[boardId],
    isStale: () => useCanvasStore.getState().staleBoardIds[boardId] !== undefined,
    refresh: (minRev) => useCanvasStore.getState().refreshBoardSnapshot(boardId, minRev)
  }
}

/** Every user whiteboard write goes through here; agent edits arrive by subscription and never do. */
export function applyUserOps(
  boardId: string,
  ops: CanvasOp[],
  target?: { runtimeId: string; signal: AbortSignal }
): Promise<CanvasApplyReceipt> {
  return applyAndRecord(boardId, ops, storeBoardSource(boardId), target)
}
