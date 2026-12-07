import React from 'react'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import {
  Background,
  BackgroundVariant,
  MiniMap,
  NodeChangeset,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type SelectionChange,
  type Viewport
} from '@xyflow/react'
import '@xyflow/react/style.css'
import './canvas.css'
import { AskBotAction } from '../ask/AskBotAction'
import { CanvasPromptBar } from '../ask/CanvasPromptBar'
import { canvasAskContextMenu } from '../ask/canvas-ask-context-menu'
import { focusSurfaceOnPointerDown } from '../create/surface-pointer-focus'
import { CanvasCreatePopover } from '../create/CanvasCreatePopover'
import { BotNodeLinksContext } from '../live/BotNodeEdges'
import { BotNodePicker } from '../live/BotNodePicker'
import { CanvasPropertiesBar } from '../properties/CanvasPropertiesBar'
import { useFileNodeIntake } from '../items/FileNodeIntake'
import { CanvasToolbar } from '../toolbar/CanvasToolbar'
import { InkDraftLayer } from '../ink/InkDraftLayer'
import { ArrowDraftLayer } from '../arrows/ArrowDraftLayer'
import { CommentComposer } from '../comments/CommentComposer'
import { beginComment } from '../comments/comment-actions'
import { useCanvasShortcuts } from '../toolbar/use-canvas-shortcuts'
import { useCanvasStore } from '../state/canvas-store'
import { CanvasZoomControls } from './CanvasZoomControls'
import { CANVAS_ZOOM, panModeForTool } from './canvas-zoom'
import { useLiveLayer } from '../live/use-live-layer'
import { useEndedPanes, useLocalRunPaneKeys } from '../live/use-ended-panes'
import { useApplyCanvasFocus } from '../focus/use-apply-canvas-focus'
import { CanvasBoardIdContext } from '../focus/canvas-board-id'
import { useCloseLivePaneOnLeave } from '../focus/use-close-live-pane-on-leave'
import { useCanvasLiveFocus } from '../focus/use-canvas-live-focus'
import { focusCanvasBrowser } from '../focus/focus-canvas-browser'
import { LIVE_EDGE_TYPES, LIVE_NODE_TYPES } from '../live/live-flow-types'
import type { CanvasBoard } from '../../../../../shared/canvas/canvas-model'

const CANVAS_GRID = 20
const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 }
const EMPTY_BOARD_ITEMS: CanvasBoard['items'] = []

function emptyBoard(boardId: string): CanvasBoard {
  return {
    schemaVersion: 1,
    id: boardId,
    name: '',
    createdAt: 0,
    updatedAt: 0,
    rev: 1,
    defaultWorkspace: null,
    agentsMayEditUserItems: false,
    pins: {},
    runs: [],
    items: EMPTY_BOARD_ITEMS
  }
}

function CanvasShortcuts({
  root,
  boardId
}: {
  root: React.RefObject<HTMLElement | null>
  boardId: string
}): null {
  useCanvasShortcuts(root, boardId)
  return null
}

/** One board's surface; keyed by board id so each board restores its own viewport. */
function BoardFlow({
  boardId,
  root,
  children
}: {
  boardId: string
  root: React.RefObject<HTMLElement | null>
  children?: React.ReactNode
}): React.JSX.Element {
  const filePicker = React.useRef<HTMLInputElement>(null)
  const files = useFileNodeIntake(boardId, root, filePicker)
  const tool = useCanvasStore((s) => s.activeTool)
  const minimapOpen = useCanvasStore((s) => s.minimapOpen)
  const { background, snapToGrid } = useCanvasStore((s) => s.viewOptions)
  const setViewport = useCanvasStore((s) => s.setViewport)
  const board = useCanvasStore((s) => s.boardsById[boardId])
  const pendingSelectId = useCanvasStore((s) =>
    s.activeBoardId === boardId ? s.pendingSelectId : null
  )
  const flow = useReactFlow()
  // Read once per mount: React Flow owns the live viewport, the store only remembers it.
  const [defaultViewport] = React.useState(
    () => useCanvasStore.getState().viewportByBoardId[boardId] ?? DEFAULT_VIEWPORT
  )
  const { panOnDrag, selectionOnDrag } = panModeForTool(tool)
  const shown = React.useMemo(() => board ?? emptyBoard(boardId), [board, boardId])
  const live = useLiveLayer(shown, useEndedPanes(shown, useLocalRunPaneKeys(shown.runs)))
  const { nodes, onNodesChange } = live
  React.useEffect(() => {
    if (!pendingSelectId || !nodes.some((node) => node.id === pendingSelectId)) {
      return
    }
    if (useCanvasStore.getState().takePendingSelection(pendingSelectId)) {
      const changes: SelectionChange[] = []
      for (const node of nodes) {
        const selected = node.id === pendingSelectId
        if (Boolean(node.selected) !== selected) {
          changes.push({ type: 'select', id: node.id, selected })
        }
      }
      onNodesChange(new NodeChangeset(changes))
    }
  }, [nodes, onNodesChange, pendingSelectId])
  const nodeIdFor = React.useMemo(() => {
    const map = new Map<string, string>()
    for (const node of live.nodes) {
      map.set(node.id, node.id)
      if (node.data.kind === 'agent' && node.data.itemId) {
        map.set(node.data.itemId, node.id)
      }
    }
    return map
  }, [live.nodes])
  useApplyCanvasFocus(boardId, nodeIdFor)
  const openLive = useCanvasLiveFocus(boardId)
  useCloseLivePaneOnLeave(boardId)
  const placing = tool === 'note' || tool === 'text' || tool === 'shape' || tool === 'frame'
  const placeOnBoard = (event: React.MouseEvent): void => {
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    void useCanvasStore.getState().placeWhiteboardItem(boardId, point)
  }
  const commentOnBoard = (event: React.MouseEvent, node?: (typeof nodes)[number]): void => {
    if (node?.data.kind === 'comment') {
      return
    }
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const title =
      event.target instanceof Element && event.target.closest('[data-canvas-frame-title]')
    const targetId =
      node &&
      (node.data.kind !== 'frame' || title) &&
      'itemId' in node.data &&
      typeof node.data.itemId === 'string'
        ? node.data.itemId
        : undefined
    beginComment(boardId, point, targetId, flow.getNodes())
  }
  const surface = (
    <ReactFlow
      nodes={nodes}
      edges={live.edges}
      nodeTypes={LIVE_NODE_TYPES}
      edgeTypes={LIVE_EDGE_TYPES}
      onNodesChange={live.onNodesChange}
      onPaneClick={tool === 'comment' ? commentOnBoard : placing ? placeOnBoard : undefined}
      // React Flow only calls onPaneClick for the pane element itself.
      onNodeClick={
        tool === 'comment'
          ? commentOnBoard
          : placing
            ? (event, node) => {
                if (node.data.kind === 'frame') {
                  placeOnBoard(event)
                }
              }
            : undefined
      }
      onNodeDoubleClick={
        tool === 'comment'
          ? undefined
          : ({ target }, node) => {
              if (node.data.kind === 'browser') {
                if (
                  target instanceof Element &&
                  (isEditableTarget(target) ||
                    target.closest(
                      'button, a, [role="button"], [data-canvas-node-controls], .react-flow__resize-control'
                    ))
                ) {
                  return
                }
                void focusCanvasBrowser(boardId, node.data.itemId)
              } else {
                openLive(node.id)
              }
            }
      }
      zoomOnDoubleClick={tool !== 'comment'}
      {...canvasAskContextMenu(boardId, flow)}
      onNodeDragStart={live.onNodeDragStart}
      onNodeDragStop={live.onNodeDragStop}
      // Delete is the canvas.delete shortcut, which removes whiteboard items through the undo stack;
      // React Flow's own key would also drop live cards from the local view only.
      deleteKeyCode={null}
      nodesDraggable={tool === 'select'}
      elementsSelectable={tool !== 'pen' && tool !== 'eraser' && tool !== 'arrow'}
      nodesConnectable={false}
      onlyRenderVisibleElements
      snapToGrid={snapToGrid}
      snapGrid={[CANVAS_GRID, CANVAS_GRID]}
      defaultViewport={defaultViewport}
      minZoom={CANVAS_ZOOM.min}
      maxZoom={CANVAS_ZOOM.max}
      panOnDrag={panOnDrag}
      selectionOnDrag={selectionOnDrag && tool !== 'arrow'}
      panOnScroll
      zoomOnPinch
      onMoveEnd={(_event, viewport) => setViewport(boardId, viewport)}
    >
      {background === 'none' ? null : (
        <Background
          variant={background === 'lines' ? BackgroundVariant.Lines : BackgroundVariant.Dots}
          gap={CANVAS_GRID}
          size={1}
        />
      )}
      <InkDraftLayer
        root={root}
        boardId={boardId}
        enabled={tool === 'pen' || tool === 'eraser'}
        eraser={tool === 'eraser'}
      />
      <ArrowDraftLayer root={root} boardId={boardId} enabled={tool === 'arrow'} />
      {/* Bottom-right holds the zoom controls and the app's floating panel toggle. */}
      {minimapOpen ? <MiniMap position="bottom-left" pannable zoomable /> : null}
      <input
        hidden
        type="file"
        multiple
        ref={filePicker}
        onChange={(event) => {
          files.onFiles(event.currentTarget.files)
          event.currentTarget.value = ''
        }}
      />
      {files.dropActive ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 ring-2 ring-inset ring-ring"
        />
      ) : null}
      <CanvasToolbar
        boardId={boardId}
        chooseFiles={files.choose}
        cancelFiles={files.busy ? files.cancel : undefined}
      />
      <CanvasPropertiesBar boardId={boardId} root={root} />
      <CanvasZoomControls />
      <CanvasShortcuts root={root} boardId={boardId} />
      <CanvasCreatePopover boardId={boardId} />
      <BotNodePicker boardId={boardId} />
      <AskBotAction boardId={boardId} />
      <CanvasPromptBar boardId={boardId} />
      <CommentComposer boardId={boardId} />
      {children}
    </ReactFlow>
  )
  return (
    <BotNodeLinksContext.Provider value={live.botLinks}>{surface}</BotNodeLinksContext.Provider>
  )
}

export function CanvasSurface({
  boardId,
  children
}: {
  boardId: string
  children?: React.ReactNode
}): React.JSX.Element {
  const root = React.useRef<HTMLDivElement>(null)
  const drawing = useCanvasStore(
    (state) =>
      state.activeTool === 'pen' || state.activeTool === 'eraser' || state.activeTool === 'arrow'
  )
  return (
    <div
      ref={root}
      tabIndex={-1}
      style={{ touchAction: drawing ? 'none' : undefined }}
      // The ring is an overlay because the flow would paint over one drawn on the root itself.
      className="relative flex min-h-0 min-w-0 flex-1 outline-none focus-visible:after:pointer-events-none focus-visible:after:absolute focus-visible:after:inset-0 focus-visible:after:z-10 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset focus-visible:after:content-['']"
      // Clicking the surface gives it focus, so its keys reach the canvas instead of the page.
      onPointerDownCapture={(event) => focusSurfaceOnPointerDown(root.current, event)}
    >
      <ReactFlowProvider key={boardId}>
        <CanvasBoardIdContext.Provider value={boardId}>
          <BoardFlow boardId={boardId} root={root}>
            {children}
          </BoardFlow>
        </CanvasBoardIdContext.Provider>
      </ReactFlowProvider>
    </div>
  )
}
