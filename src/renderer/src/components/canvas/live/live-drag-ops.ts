import type { Node } from '@xyflow/react'
import type { CanvasBoard, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import type { LiveNodeData } from './live-node-types'
import { whiteboardDragOps } from '../whiteboard/frame-membership'
import { arrowBodyDragOp } from '../arrows/arrow-gesture-ops'

type Point = { x: number; y: number }

function isLiveNodeData(data: unknown): data is LiveNodeData {
  return typeof data === 'object' && data !== null && 'kind' in data
}

/** React Flow hands drag handlers untyped nodes; every node on this surface carries live data. */
function liveData(node: Node): LiveNodeData | null {
  return isLiveNodeData(node.data) ? node.data : null
}

const WHITEBOARD_KINDS: ReadonlySet<unknown> = new Set([
  'note',
  'text',
  'shape',
  'frame',
  'ink',
  'bot',
  'file',
  'browser'
])

function isWhiteboardData(data: unknown): data is { kind: string; itemId: string; rev: number } {
  return (
    typeof data === 'object' &&
    data !== null &&
    'kind' in data &&
    WHITEBOARD_KINDS.has(data.kind) &&
    'itemId' in data &&
    typeof data.itemId === 'string' &&
    'rev' in data &&
    typeof data.rev === 'number'
  )
}

/** Ops for every node of a finished drag, sent as one batch. A free pane item moves its own item,
 *  and so does the coordinator whose item anchors its Run frame (in board coordinates, so the frame
 *  follows); whiteboard nodes update their items (a frame drag carries its members); everything else
 *  (Run frames, tasks, Run agents) is a pin relative to its parent. */
export function dragStopOps(
  nodes: readonly Node[],
  absolute: (node: Node) => Point,
  items: readonly CanvasItem[] = []
): CanvasOp[] {
  const whiteboard = nodes.flatMap((node) =>
    isWhiteboardData(node.data)
      ? [
          {
            id: node.data.itemId,
            rev: node.data.rev,
            position: absolute(node),
            ...(node.data.kind === 'bot' ? { w: node.width, h: node.height } : {})
          }
        ]
      : []
  )
  const pins = nodes
    .filter(
      (node) =>
        !isWhiteboardData(node.data) && node.data.kind !== 'arrow' && node.data.kind !== 'comment'
    )
    .map((node): CanvasOp => {
      const data = liveData(node)
      const round = (point: Point): Point => ({ x: Math.round(point.x), y: Math.round(point.y) })
      if (data?.kind === 'agent' && data.itemId && data.itemRev) {
        if (data.runKey === null) {
          return {
            op: 'update',
            id: data.itemId,
            expectedRev: data.itemRev,
            patch: round(node.position)
          }
        }
        if (data.anchorsFrame) {
          return {
            op: 'update',
            id: data.itemId,
            expectedRev: data.itemRev,
            patch: round(absolute(node))
          }
        }
      }
      return { op: 'pin', nodeId: node.id, position: round(node.position) }
    })
  const livePathItems = new Set(pins.flatMap((op) => (op.op === 'update' ? [op.id] : [])))
  const arrows = nodes.flatMap((node) => {
    if (node.data.kind !== 'arrow') {
      return []
    }
    const item = items.find((entry) => entry.id === node.data.itemId)
    const op =
      item?.kind === 'arrow' && typeof node.data.rev === 'number'
        ? arrowBodyDragOp({ ...item, rev: node.data.rev }, absolute(node))
        : null
    return op ? [op] : []
  })
  const comments: CanvasOp[] = nodes.flatMap((node): CanvasOp[] => {
    if (node.data.kind !== 'comment') {
      return []
    }
    const item = items.find((entry) => entry.id === node.data.itemId)
    return !node.parentId && item?.kind === 'comment' && !item.locked
      ? [
          {
            op: 'update',
            id: item.id,
            expectedRev: typeof node.data.rev === 'number' ? node.data.rev : item.rev,
            patch: { x: Math.round(absolute(node).x), y: Math.round(absolute(node).y) }
          }
        ]
      : []
  })
  return [...pins, ...arrows, ...comments, ...whiteboardDragOps(whiteboard, items, livePathItems)]
}

/** "Re-layout Run": drop the pins of the Run's frame and children so the layout places them again. */
export function relayoutRunOps(
  board: Pick<CanvasBoard, 'pins'>,
  nodeIdsOfRun: readonly string[]
): CanvasOp[] {
  return nodeIdsOfRun
    .filter((id) => id in board.pins)
    .map((nodeId) => ({ op: 'pin', nodeId, position: null }))
}
