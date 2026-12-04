import {
  CANVAS_INITIAL_ITEM_REV,
  CANVAS_MAX_ITEMS_PER_BOARD,
  type CanvasItem
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasApplyReceipt, CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { applyOps, applyOpsOnRuntime, applyOpsWithBoardItems } from './canvas-board-client'

const createdByBoard = new Map<string, Set<string>>()
const MAX_TRACKED_IDS = CANVAS_MAX_ITEMS_PER_BOARD * 2

export function wasCreatedInCanvasWindow(boardId: string, itemId: string): boolean {
  return createdByBoard.get(boardId)?.has(itemId) ?? false
}

export function rememberCanvasCreates(boardId: string, items: readonly CanvasItem[]): void {
  if (!items.length) {
    return
  }
  const ids = createdByBoard.get(boardId) ?? new Set<string>()
  for (const item of items) {
    ids.add(item.id)
  }
  const excess = ids.size - MAX_TRACKED_IDS
  let removed = 0
  for (const id of ids) {
    if (removed >= excess) {
      break
    }
    ids.delete(id)
    removed++
  }
  createdByBoard.set(boardId, ids)
}

export async function applyCanvasOpsTrackingCreates(
  boardId: string,
  ops: CanvasOp[],
  trackCreates = true,
  expectedRuntimeId?: string,
  items?: readonly CanvasItem[]
): Promise<CanvasApplyReceipt> {
  const receipt = await (expectedRuntimeId
    ? applyOpsOnRuntime(boardId, ops, expectedRuntimeId, items)
    : items?.some((item) => item.kind === 'browser' || (item.kind === 'comment' && item.pageRef))
      ? applyOpsWithBoardItems(boardId, ops, items)
      : applyOps(boardId, ops))
  if (trackCreates && ops.some((op) => op.op === 'create')) {
    rememberCanvasCreates(
      boardId,
      receipt.upserted.filter((item) => item.rev === CANVAS_INITIAL_ITEM_REV)
    )
  }
  return receipt
}

export function forgetCanvasCreates(boardId: string): void {
  createdByBoard.delete(boardId)
}
