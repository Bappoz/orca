import React from 'react'
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  type Viewport
} from '@xyflow/react'
import '@xyflow/react/style.css'
import './canvas.css'
import { isEditableTarget } from '@/lib/text-input/focus/editable-target'
import { CanvasToolbar } from '../toolbar/CanvasToolbar'
import { useCanvasShortcuts } from '../toolbar/use-canvas-shortcuts'
import { useCanvasStore } from '../state/canvas-store'
import { CanvasZoomControls } from './CanvasZoomControls'
import { CANVAS_ZOOM, panModeForTool } from './canvas-zoom'

const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 }
const NO_NODES: never[] = []

function CanvasShortcuts({ root }: { root: React.RefObject<HTMLElement | null> }): null {
  useCanvasShortcuts(root)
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
  const tool = useCanvasStore((s) => s.activeTool)
  const minimapOpen = useCanvasStore((s) => s.minimapOpen)
  const setViewport = useCanvasStore((s) => s.setViewport)
  // Read once per mount: React Flow owns the live viewport, the store only remembers it.
  const [defaultViewport] = React.useState(
    () => useCanvasStore.getState().viewportByBoardId[boardId] ?? DEFAULT_VIEWPORT
  )
  const { panOnDrag, selectionOnDrag } = panModeForTool(tool)
  return (
    <ReactFlow
      nodes={NO_NODES}
      edges={NO_NODES}
      defaultViewport={defaultViewport}
      minZoom={CANVAS_ZOOM.min}
      maxZoom={CANVAS_ZOOM.max}
      panOnDrag={panOnDrag}
      selectionOnDrag={selectionOnDrag}
      panOnScroll
      zoomOnPinch
      onMoveEnd={(_event, viewport) => setViewport(boardId, viewport)}
    >
      <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
      {/* Bottom-right holds the zoom controls and the app's floating panel toggle. */}
      {minimapOpen ? <MiniMap position="bottom-left" pannable zoomable /> : null}
      <CanvasToolbar />
      <CanvasZoomControls />
      <CanvasShortcuts root={root} />
      {children}
    </ReactFlow>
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
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="relative flex min-h-0 min-w-0 flex-1 outline-none"
      // Clicking the surface gives it focus, so its keys reach the canvas instead of the page.
      onPointerDownCapture={(event) => {
        if (!isEditableTarget(event.target)) {
          root.current?.focus({ preventScroll: true })
        }
      }}
    >
      <ReactFlowProvider key={boardId}>
        <BoardFlow boardId={boardId} root={root}>
          {children}
        </BoardFlow>
      </ReactFlowProvider>
    </div>
  )
}
