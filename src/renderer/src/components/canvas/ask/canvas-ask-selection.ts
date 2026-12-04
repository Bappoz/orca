import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import type { BotCanvasAsk } from '../../../../../shared/bots/bot-canvas-ask'
import { runKey } from '../live/live-ids'

export type CanvasAskSelection = Required<Pick<BotCanvasAsk, 'itemIds' | 'runs' | 'at'>>

type Point = { x: number; y: number }
type SelectedNode = {
  data: Record<string, unknown>
  width?: number
  measured?: { width?: number }
}

/** Gap between the selection and the comment the ask leaves beside it. */
const COMMENT_GAP = 24

/** What a canvas selection asks about: board items by id, live nodes as their bound Run. */
export function canvasAskSelection<T extends SelectedNode>(
  selected: readonly T[],
  board: Pick<CanvasBoard, 'items' | 'runs'>,
  absolute: (node: T) => Point
): CanvasAskSelection | null {
  const onBoard = new Set(board.items.map((item) => item.id))
  const bound = new Map(
    board.runs
      .filter((run) => run.state === 'bound')
      .map((run) => [runKey(run.target, run.runId), { target: run.target, runId: run.runId }])
  )
  const itemIds = new Set<string>()
  const runs = new Map<string, CanvasAskSelection['runs'][number]>()
  let right = -Infinity
  let top = Infinity
  for (const node of selected) {
    const { itemId, runKey: key } = node.data
    const item = typeof itemId === 'string' && onBoard.has(itemId) ? itemId : null
    const run = typeof key === 'string' ? bound.get(key) : undefined
    if (item) {
      itemIds.add(item)
    }
    if (run) {
      runs.set(runKey(run.target, run.runId), run)
    }
    if (item || run) {
      const point = absolute(node)
      right = Math.max(right, point.x + (node.measured?.width ?? node.width ?? 0))
      top = Math.min(top, point.y)
    }
  }
  if (itemIds.size === 0 && runs.size === 0) {
    return null
  }
  return {
    itemIds: [...itemIds],
    runs: [...runs.values()],
    at: { x: Math.round(right + COMMENT_GAP), y: Math.round(top) }
  }
}
