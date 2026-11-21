import React from 'react'
import {
  useNodesState,
  useReactFlow,
  type Node,
  type OnNodeDrag,
  type SelectionDragHandler
} from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import { applyOps } from '../state/canvas-board-client'
import { reportCanvasFailure } from '../state/canvas-store'
import { dragStopOps } from './live-drag-ops'
import type { LiveEdge, LiveNode } from './live-node-types'
import { useLiveRunsStore } from './live-runs-store'
import { reuseStableNodes } from './reuse-stable-nodes'
import { buildLiveLayer } from './run-graph-adapter'
import { useRunGraphSubscriptions } from './use-run-graph-subscriptions'
import { useMinuteClock } from './use-minute-clock'
import './live-layer.css'

const NO_ENDED: ReadonlySet<string> = new Set()

export type LiveLayer = {
  nodes: LiveNode[]
  edges: LiveEdge[]
  onNodesChange: ReturnType<typeof useNodesState<LiveNode>>[2]
  onNodeDragStop: OnNodeDrag<Node>
  onSelectionDragStop: SelectionDragHandler<Node>
}

/** The board's derived live layer, kept in React Flow node state so drags and selection work;
 *  every rebuild reuses unchanged node objects, so memoised cards do not re-render. */
export function useLiveLayer(
  board: CanvasBoard,
  endedPaneKeys: ReadonlySet<string> = NO_ENDED
): LiveLayer {
  const t = useTranslate()
  useRunGraphSubscriptions(board.runs)
  const runs = useLiveRunsStore((s) => s.runs)
  const collapsed = useLiveRunsStore((s) => s.collapsed)
  const now = useMinuteClock()
  const built = React.useMemo(
    () =>
      buildLiveLayer(
        {
          board: { items: board.items, pins: board.pins, runs: board.runs },
          runs,
          endedPaneKeys,
          collapsedRunKeys: new Set(Object.keys(collapsed))
        },
        now
      ),
    [board.items, board.pins, board.runs, runs, endedPaneKeys, collapsed, now]
  )
  const [nodes, setNodes, onNodesChange] = useNodesState<LiveNode>(built.nodes)
  React.useEffect(() => {
    setNodes((previous) => reuseStableNodes(previous, built.nodes))
  }, [built.nodes, setNodes])

  const boardId = board.id
  const flow = useReactFlow()
  const persistDrag = React.useCallback(
    (dragged: Node[]) => {
      const absolute = (node: Node) =>
        flow.getInternalNode(node.id)?.internals.positionAbsolute ?? node.position
      const ops = dragStopOps(dragged, absolute)
      if (ops.length > 0) {
        applyOps(boardId, ops).catch((error: unknown) =>
          reportCanvasFailure(error, t('canvas.live.moveFailed', 'Could not move that card.'))
        )
      }
    },
    [boardId, flow, t]
  )
  // Every dragged node is persisted, not only the one under the pointer.
  const onNodeDragStop = React.useCallback<OnNodeDrag<Node>>(
    (_event, _node, dragged) => persistDrag(dragged),
    [persistDrag]
  )
  const onSelectionDragStop = React.useCallback<SelectionDragHandler<Node>>(
    (_event, dragged) => persistDrag(dragged),
    [persistDrag]
  )
  return { nodes, edges: built.edges, onNodesChange, onNodeDragStop, onSelectionDragStop }
}
