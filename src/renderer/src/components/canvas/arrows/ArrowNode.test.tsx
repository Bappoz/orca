// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider, useReactFlow, type ReactFlowInstance } from '@xyflow/react'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { CanvasBoardIdContext } from '../focus/canvas-board-id'
import { buildWhiteboardNodes } from '../whiteboard/whiteboard-nodes'
import { WHITEBOARD_NODE_TYPES, type WhiteboardNode } from '../whiteboard/whiteboard-node-types'
import { useNoteDraftStore } from '../whiteboard/note-draft-store'
import { useCanvasStore } from '../state/canvas-store'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { useCanvasShortcuts } from '../toolbar/use-canvas-shortcuts'

type Flow = ReactFlowInstance<WhiteboardNode>
function Capture({
  ready,
  root
}: {
  ready: (flow: Flow) => void
  root: React.RefObject<HTMLElement | null>
}) {
  const flow = useReactFlow<WhiteboardNode>()
  useCanvasShortcuts(root, 'b1', { open: () => {}, cancel: () => false })
  React.useEffect(() => ready(flow), [flow, ready])
  return null
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 800, 600)
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  )
  useNoteDraftStore.getState().dropBoard('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('double-clicks the real bound-arrow hit path into its editor without zooming the flow', async () => {
  const items: CanvasItem[] = [
    makeNote('n'),
    {
      ...makeNote('a'),
      kind: 'arrow',
      label: 'Before',
      from: { itemId: 'n' },
      to: { x: 400, y: 60 }
    },
    {
      ...makeNote('free'),
      kind: 'arrow',
      label: '',
      from: { x: 300, y: 200 },
      to: { x: 400, y: 200 }
    }
  ]
  useCanvasStore.setState({ activeBoardId: 'b1', boardsById: { b1: makeBoard({ items }) } })
  let api: Flow | undefined
  const ready = (flow: Flow): void => {
    api = flow
  }
  const root = React.createRef<HTMLDivElement>()
  const view = render(
    <div ref={root}>
      <ReactFlowProvider>
        <CanvasBoardIdContext.Provider value="b1">
          <ReactFlow
            width={800}
            height={600}
            defaultNodes={buildWhiteboardNodes(items)}
            nodeTypes={WHITEBOARD_NODE_TYPES}
            onlyRenderVisibleElements={false}
          >
            <Capture ready={ready} root={root} />
          </ReactFlow>
        </CanvasBoardIdContext.Provider>
      </ReactFlowProvider>
    </div>
  )
  const arrow = view.getByTestId('rf__node-a')
  const hit = arrow.querySelector('path[stroke="transparent"]')
  if (!api || !hit) {
    throw new Error('Real arrow/flow failed to mount')
  }
  const freeHit = view.getByTestId('rf__node-free').querySelector('path[stroke="transparent"]')
  if (!freeHit) {
    throw new Error('Free-arrow hit path failed to mount')
  }
  fireEvent.mouseDown(freeHit, { clientX: 350, clientY: 200, button: 0, buttons: 1, view: window })
  fireEvent.mouseMove(window, { clientX: 360, clientY: 210, buttons: 1, view: window })
  fireEvent.mouseMove(window, { clientX: 380, clientY: 230, buttons: 1, view: window })
  fireEvent.mouseUp(window, { clientX: 380, clientY: 230, button: 0, view: window })
  expect(api.getNode('free')?.position).toEqual({ x: 320, y: 220 })
  await act(async () => vi.advanceTimersByTimeAsync(0))
  fireEvent.click(hit)
  expect(api.getNode('a')?.selected).toBe(true)
  expect(view.queryByRole('textbox', { name: 'Edit arrow label' })).toBeNull()
  fireEvent.doubleClick(hit, { clientX: 300, clientY: 60, view: window })
  await act(async () => vi.advanceTimersByTimeAsync(500))
  expect(api.getZoom()).toBe(1)
  expect(view.getByRole('textbox', { name: 'Edit arrow label' })).toHaveProperty('value', 'Before')
  act(() => useNoteDraftStore.getState().close('b1', 'a'))
  fireEvent.keyDown(arrow, { key: 'Enter', code: 'Enter' })
  expect(view.getByRole('textbox', { name: 'Edit arrow label' })).toHaveProperty('value', 'Before')
  expect(api.getZoom()).toBe(1)
})
