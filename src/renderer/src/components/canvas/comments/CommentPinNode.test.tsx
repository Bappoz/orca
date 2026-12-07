// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider, useReactFlow, type ReactFlowInstance } from '@xyflow/react'
import { CanvasBoardIdContext } from '../focus/canvas-board-id'
import { WHITEBOARD_NODE_TYPES } from '../whiteboard/whiteboard-node-types'
import { useCanvasShortcuts } from '../toolbar/use-canvas-shortcuts'
import { useCanvasStore } from '../state/canvas-store'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { useNoteDraftStore } from '../whiteboard/note-draft-store'
import { useCommentViewStore } from './comment-view-store'
import { buildCommentNodes, type CommentPin } from './comment-nodes'

const apply = vi.hoisted(() => vi.fn())
vi.mock('../undo/apply-user-ops', () => ({ applyUserOps: apply }))

function Capture({
  ready,
  root
}: {
  ready: (flow: ReactFlowInstance<CommentPin>) => void
  root: React.RefObject<HTMLElement | null>
}) {
  const flow = useReactFlow<CommentPin>()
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
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  useCommentViewStore.setState(useCommentViewStore.getInitialState(), true)
  useNoteDraftStore.setState({ draftsByBoardId: {} })
  apply.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('routes real Flow pin double-click and keys to the thread without zoom or accidental movement, preserving a culled reply draft', async () => {
  const board = makeBoard({
    items: [{ ...makeNote('c'), kind: 'comment', resolved: false, thread: [] }]
  })
  useCanvasStore.setState({ activeBoardId: 'b1', boardsById: { b1: board } })
  let api: ReactFlowInstance<CommentPin> | undefined
  const ready = (flow: ReactFlowInstance<CommentPin>): void => {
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
            defaultNodes={buildCommentNodes(board.items, [])}
            nodeTypes={WHITEBOARD_NODE_TYPES}
            onlyRenderVisibleElements={false}
          >
            <Capture ready={ready} root={root} />
          </ReactFlow>
        </CanvasBoardIdContext.Provider>
      </ReactFlowProvider>
    </div>
  )
  const button = view.getByRole('button', { name: /^Open comment thread/ })
  if (!api) {
    throw new Error('Flow failed to mount')
  }
  const position = api.getNode('c')?.position
  fireEvent.mouseDown(button, { button: 0, buttons: 1, clientX: 10, clientY: 10, view: window })
  fireEvent.mouseUp(window, { button: 0, clientX: 10, clientY: 10, view: window })
  await act(async () => vi.advanceTimersByTimeAsync(0))
  fireEvent.click(button)
  fireEvent.click(button)
  fireEvent.doubleClick(button, { clientX: 10, clientY: 10, view: window })
  await act(async () => vi.advanceTimersByTimeAsync(500))
  expect(api.getZoom()).toBe(1)
  expect(api.getNode('c')?.position).toEqual(position)
  const reply = view.getByRole('textbox', { name: 'Reply' })
  fireEvent.change(reply, { target: { value: 'Keep this draft' } })
  fireEvent.keyDown(reply, { key: 'Escape', isComposing: true })
  expect(useCommentViewStore.getState().openByBoardId.b1).toBe('c')
  fireEvent.keyDown(reply, { key: 'c', code: 'KeyC' })
  expect(useCanvasStore.getState().activeTool).toBe('select')
  act(() => api?.setNodes([]))
  act(() => api?.setNodes(buildCommentNodes(board.items, [])))
  expect(view.getByRole('textbox', { name: 'Reply' })).toHaveProperty('value', 'Keep this draft')
  apply.mockRejectedValue(new Error('offline'))
  fireEvent.keyDown(view.getByRole('textbox', { name: 'Reply' }), { key: 'Enter', ctrlKey: true })
  await act(async () => vi.advanceTimersByTimeAsync(0))
  expect(apply).toHaveBeenCalledWith('b1', [
    { op: 'comment-reply', id: 'c', body: 'Keep this draft' }
  ])
  expect(view.getByRole('textbox', { name: 'Reply' })).toHaveProperty('value', 'Keep this draft')
})
