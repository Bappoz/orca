import type { CanvasItem } from '../../shared/canvas/canvas-model'
import type { CanvasBoardSummary } from '../../shared/canvas/canvas-ops'
import { escapeCanvasText } from '../../shared/canvas/canvas-board-summary-text'

export {
  formatCanvasBoard,
  summarizeCanvasBoard
} from '../../shared/canvas/canvas-board-summary-text'

export function formatCanvasFocus(nodeId: string | null) {
  return ({ delivered }: { delivered: number }): string =>
    delivered === 0
      ? 'No Orca window is showing Canvas. Turn it on in Settings → Experimental.'
      : `Focused ${escapeCanvasText(nodeId ?? 'the board')} in ${delivered} window${delivered === 1 ? '' : 's'}.`
}

export function formatCanvasBoards({ boards }: { boards: CanvasBoardSummary[] }): string {
  if (boards.length === 0) {
    return 'No boards. Create one from the Canvas view.'
  }
  return boards
    .map(
      (board) =>
        `${escapeCanvasText(board.id)}  ${escapeCanvasText(board.name)}  (${board.itemCount} items, ${board.runCount} Runs)`
    )
    .join('\n')
}

export function formatCanvasWrite(result: {
  rev: number
  upserted: CanvasItem[]
  removed: string[]
}): string {
  const lines = [
    ...result.upserted.map(
      (item) => `${item.kind} ${escapeCanvasText(item.id)} at rev ${item.rev}`
    ),
    ...result.removed.map((id) => `Deleted ${escapeCanvasText(id)}`)
  ]
  return lines.length > 0 ? lines.join('\n') : 'No change.'
}
