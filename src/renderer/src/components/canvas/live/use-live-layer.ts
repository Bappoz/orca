import React from 'react'
import {
  useNodesState,
  useReactFlow,
  useViewportStore,
  type Node,
  type OnNodeDrag
} from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'
import { CANVAS_MAX_OPS_PER_APPLY } from '../../../../../shared/canvas/canvas-model'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure } from '../state/canvas-store'
import { buildCommentNodes, type CommentPin } from '../comments/comment-nodes'
import { useCommentViewStore } from '../comments/comment-view-store'
import { buildWhiteboardNodes } from '../whiteboard/whiteboard-nodes'
import type { WhiteboardNode } from '../whiteboard/whiteboard-node-types'
import { createBotNodeLinks } from './BotNodeEdges'
import { isCompactZoom } from './semantic-zoom'
import { useBotCanvasPanes, useBotWorkerEdges } from './BotNodes'
import { dragStopOps } from './live-drag-ops'
import { openCanvasBotDrop } from '../ask/canvas-bot-drop'
import {
  claimGeometry,
  registerGeometryRestorer,
  rollbackGeometry,
  releaseGeometry,
  settleGeometry
} from './geometry-rollback'
import type { LiveEdge, LiveNode } from './live-node-types'
import { useLiveRunsStore } from './live-runs-store'
import { reuseStableNodes } from './reuse-stable-nodes'
import { buildLiveLayer } from './run-graph-adapter'
import { useRunGraphSubscriptions } from './use-run-graph-subscriptions'
import { useMinuteClock } from './use-minute-clock'
import './live-layer.css'

/** Every node the surface draws: whiteboard items first, then the derived live layer. */
export type CanvasNode = WhiteboardNode | LiveNode | CommentPin

const NO_ENDED: ReadonlySet<string> = new Set()

export type LiveLayer = {
  nodes: CanvasNode[]
  edges: LiveEdge[]
  botLinks: ReturnType<typeof createBotNodeLinks>
  onNodesChange: ReturnType<typeof useNodesState<CanvasNode>>[2]
  onNodeDragStart: OnNodeDrag<Node>
  onNodeDragStop: OnNodeDrag<Node>
}

/** The board's derived live layer, kept in React Flow node state so drags and selection work;
 *  every rebuild reuses unchanged node objects, so memoised cards do not re-render. */
export function useLiveLayer(
  board: CanvasBoard,
  endedPaneKeys: ReadonlySet<string> = NO_ENDED
): LiveLayer {
  const t = useTranslate()
  useRunGraphSubscriptions(board.runs)
  const showResolved = useCommentViewStore((s) => s.showResolved)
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
  const [botLinks] = React.useState(createBotNodeLinks)
  const compactBots = useViewportStore((state) => isCompactZoom(state.transform[2]))
  const botPanes = useBotCanvasPanes(built.nodes)
  const whiteboard = React.useMemo(
    () => buildWhiteboardNodes(board.items, built.nodes, botPanes, compactBots),
    [board.items, built.nodes, botPanes, compactBots]
  )
  const botEdges = useBotWorkerEdges(botLinks, board.items, botPanes)
  const edges = React.useMemo(() => [...built.edges, ...botEdges], [built.edges, botEdges])
  const merged = React.useMemo<CanvasNode[]>(() => {
    const parents = [...whiteboard, ...built.nodes]
    return [...parents, ...buildCommentNodes(board.items, parents, showResolved)]
  }, [whiteboard, built.nodes, board.items, showResolved])
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(merged)
  React.useEffect(() => {
    setNodes((previous) => reuseStableNodes(previous, merged))
  }, [merged, setNodes])

  const boardId = board.id
  const flow = useReactFlow()
  const mergedRef = React.useRef(merged)
  React.useEffect(() => {
    mergedRef.current = merged
  }, [merged])
  // Items as the gesture started on: held while any node is mid-drag, so revs and geometry match
  // what the user saw, and a concurrent agent edit makes the write stale instead of being overwritten.
  const gestureItems = React.useRef(board.items)
  const dragging = nodes.some((node) => node.dragging)
  React.useEffect(() => {
    if (!dragging) {
      gestureItems.current = board.items
    }
  }, [dragging, board.items])

  const restoreNodes = React.useCallback(
    (ids: ReadonlySet<string>) => {
      const authoritative = new Map(mergedRef.current.map((node) => [node.id, node]))
      setNodes((previous) =>
        previous.map((node) => {
          const saved = authoritative.get(node.id)
          return saved && ids.has(node.id) ? { ...saved, selected: node.selected } : node
        })
      )
    },
    [setNodes]
  )
  React.useEffect(() => registerGeometryRestorer(board.id, restoreNodes), [board.id, restoreNodes])
  // The gesture's token: claimed at drag start for the dragged nodes and their frame descendants.
  const gesture = React.useRef<number | null>(null)
  const nodesRef = React.useRef(nodes)
  React.useEffect(() => {
    nodesRef.current = nodes
  }, [nodes])
  const onNodeDragStart = React.useCallback<OnNodeDrag<Node>>(
    (_event, _node, dragged) => {
      const owned = new Set(dragged.map((node) => node.id))
      let grew = true
      while (grew) {
        grew = false
        for (const node of nodesRef.current) {
          if (!owned.has(node.id) && node.parentId !== undefined && owned.has(node.parentId)) {
            owned.add(node.id)
            grew = true
          }
        }
      }
      if (gesture.current !== null) {
        releaseGeometry(boardId, gesture.current)
      }
      gesture.current = claimGeometry(boardId, owned)
    },
    [boardId]
  )
  // A drag that ends without a drop (aborted) gives its nodes back.
  React.useEffect(() => {
    if (!dragging && gesture.current !== null) {
      releaseGeometry(boardId, gesture.current)
      gesture.current = null
    }
  }, [dragging, boardId])
  const persistDrag = React.useCallback(
    (dragged: Node[]) => {
      const token =
        gesture.current ??
        claimGeometry(
          boardId,
          dragged.map((node) => node.id)
        )
      gesture.current = null
      const absolute = (node: Node) =>
        flow.getInternalNode(node.id)?.internals.positionAbsolute ?? node.position
      const ops = dragStopOps(dragged, absolute, gestureItems.current)
      gestureItems.current = board.items
      if (ops.length === 0) {
        releaseGeometry(boardId, token)
        return
      }
      const affected = new Set([
        ...dragged.map((node) => node.id),
        ...ops.flatMap((op) => (op.op === 'update' ? [op.id] : []))
      ])
      claimGeometry(boardId, affected, token)
      if (ops.length > CANVAS_MAX_OPS_PER_APPLY) {
        reportCanvasFailure(
          null,
          t('canvas.live.moveTooLarge', 'That frame has too many items to move at once.')
        )
        rollbackGeometry(boardId, token)
        return
      }
      applyUserOps(boardId, ops).then(
        () => settleGeometry(boardId, token),
        (error: unknown) => {
          reportCanvasFailure(error, t('canvas.live.moveFailed', 'Could not move that card.'))
          rollbackGeometry(boardId, token)
        }
      )
    },
    [boardId, board.items, flow, t]
  )
  // XYFlow calls onNodeDragStop for every drag, then onSelectionDragStop for a selection-box drag
  // with the same nodes: this one callback owns the write so the batch is sent once.
  const onNodeDragStop = React.useCallback<OnNodeDrag<Node>>(
    (event, _node, dragged) => {
      if (openCanvasBotDrop(event, dragged, flow, gestureItems.current)) {
        // The card goes back: handing over moves the workspace, not the card.
        if (gesture.current !== null) {
          rollbackGeometry(boardId, gesture.current)
          gesture.current = null
        }
        gestureItems.current = board.items
        return
      }
      persistDrag(dragged)
    },
    [persistDrag, flow, boardId, board.items]
  )
  return { nodes, edges, botLinks, onNodesChange, onNodeDragStart, onNodeDragStop }
}
