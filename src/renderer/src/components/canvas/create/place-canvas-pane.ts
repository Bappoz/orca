import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import type { CanvasPaneRef } from '../../../../../shared/canvas/canvas-model'
import { paneTabLocation } from '../live/pane-pty'
import { paneIdentity } from '../live/live-ids'
import { getBoard } from '../state/canvas-board-client'
import { applyCanvasOpsTrackingCreates } from '../state/canvas-created-items'

type Placement = 'created' | 'skipped'

// Concurrent callers for one pane share the first caller's outcome.
const inFlight = new Map<string, Promise<Placement>>()

async function place(args: {
  boardId: string
  ref: CanvasPaneRef
  point: { x: number; y: number }
}): Promise<Placement> {
  const identity = paneIdentity(args.ref.target, args.ref.paneKey)
  const board = await getBoard(args.boardId)
  if (
    board.items.some(
      (item) =>
        item.kind === 'pane' && paneIdentity(item.pane.target, item.pane.paneKey) === identity
    )
  ) {
    return 'skipped'
  }
  // The tab can close while the board is read; never leave a card without its tab.
  if (!paneTabLocation(args.ref.paneKey, useAppStore.getState())) {
    throw new Error(translate('canvas.addTab.gone', 'This terminal is no longer open.'))
  }
  await applyCanvasOpsTrackingCreates(args.boardId, [
    { op: 'create', item: { kind: 'pane', x: args.point.x, y: args.point.y, pane: args.ref } }
  ])
  return 'created'
}

export function placeCanvasPane(args: {
  boardId: string
  ref: CanvasPaneRef
  point: { x: number; y: number }
}): Promise<Placement> {
  const key = `${args.boardId}|${paneIdentity(args.ref.target, args.ref.paneKey)}`
  const pending = inFlight.get(key)
  if (pending) {
    return pending
  }
  const run = place(args).finally(() => inFlight.delete(key))
  inFlight.set(key, run)
  return run
}
