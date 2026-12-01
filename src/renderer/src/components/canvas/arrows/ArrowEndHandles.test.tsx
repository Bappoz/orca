// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'
import { CanvasBoardIdContext } from '../focus/canvas-board-id'
import { toast } from 'sonner'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    screenToFlowPosition: (p: { x: number; y: number }) => p,
    getZoom: () => 1,
    getNodes: () => []
  }),
  useViewportStore: (selector: (state: { transform: [number, number, number] }) => number) =>
    selector({ transform: [0, 0, 1] }),
  ViewportPortal: ({ children }: { children: React.ReactNode }) => children
}))

import { ArrowEndHandles } from './ArrowEndHandles'
import { useCanvasStore } from '../state/canvas-store'
import { forgetCanvasHistory } from '../undo/canvas-undo-history'

beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
  vi.mocked(toast.error).mockClear()
})
afterEach(cleanup)

it('rebinds then frees an endpoint through the shared capture and one undo batch per release', async () => {
  const board = makeBoard({
    items: [
      { ...makeNote('n'), x: 300 },
      {
        ...makeNote('a', 3),
        kind: 'arrow',
        label: '',
        from: { x: 0, y: 200 },
        to: { x: 100, y: 200 }
      }
    ]
  })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  useCanvasStore.setState({ activeBoardId: 'b1', activeTool: 'select' })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const { getByRole, getByTestId } = render(
    <CanvasBoardIdContext.Provider value="b1">
      <div className="react-flow">
        <div className="react-flow__pane" data-testid="pane" />
        <div className="react-flow__node">
          <ArrowEndHandles
            itemId="a"
            from={{ x: 0, y: 200 }}
            to={{ x: 100, y: 200 }}
            origin={{ x: 0, y: 200 }}
          />
        </div>
      </div>
    </CanvasBoardIdContext.Provider>
  )
  const send = (target: EventTarget, type: string, x: number, y: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        clientX: x,
        clientY: y
      })
    )
  const handle = getByRole('button', { name: 'Arrow end' })
  act(() => send(handle, 'pointerdown', 100, 200))
  await act(async () => send(getByTestId('pane'), 'pointerup', 100, 200))
  act(() => send(handle, 'pointerdown', 100, 200))
  await act(async () => send(getByTestId('pane'), 'pointerup', 350, 50))
  await act(async () => fireEvent.keyDown(handle, { key: 'ArrowRight' }))
  expect(host.current().items.find((item) => item.id === 'a')).toMatchObject({
    to: { itemId: 'n' }
  })
  act(() => send(handle, 'pointerdown', 350, 50))
  await act(async () => send(getByTestId('pane'), 'pointerup', 600, 200))
  expect(client.applyOps.mock.calls).toEqual([
    ['b1', [{ op: 'update', id: 'a', expectedRev: 3, patch: { to: { itemId: 'n' } } }]],
    ['b1', [{ op: 'update', id: 'a', expectedRev: 4, patch: { to: { x: 600, y: 200 } } }]]
  ])
  await act(async () => {
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    fireEvent.keyDown(handle, { key: 'ArrowRight' })
    fireEvent.keyDown(handle, { key: 'ArrowRight', repeat: true })
  })
  expect(host.current().items.find((item) => item.id === 'a')).toMatchObject({
    rev: 6,
    to: { x: 601, y: 200 }
  })
  await act(async () => fireEvent.keyDown(handle, { key: 'ArrowRight' }))
  expect(host.current().items.find((item) => item.id === 'a')).toMatchObject({
    rev: 7,
    to: { x: 602, y: 200 }
  })
  expect(toast.error).not.toHaveBeenCalled()
})

it('sends the next nudge with the saved rev when the stream lags behind the receipt', async () => {
  const board = makeBoard({
    items: [
      {
        ...makeNote('a', 3),
        kind: 'arrow',
        label: '',
        from: { x: 0, y: 200 },
        to: { x: 100, y: 200 }
      }
    ]
  })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(board, () => {}, { lagging: true })
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const { getByRole } = render(
    <CanvasBoardIdContext.Provider value="b1">
      <ArrowEndHandles
        itemId="a"
        from={{ x: 0, y: 200 }}
        to={{ x: 100, y: 200 }}
        origin={{ x: 0, y: 200 }}
      />
    </CanvasBoardIdContext.Provider>
  )
  const handle = getByRole('button', { name: 'Arrow end' })
  await act(async () => fireEvent.keyDown(handle, { key: 'ArrowRight' }))
  await act(async () => fireEvent.keyDown(handle, { key: 'ArrowRight' }))
  expect(host.current().items[0]).toMatchObject({ rev: 5, to: { x: 102, y: 200 } })
  expect(toast.error).not.toHaveBeenCalled()
})

function renderLaggingArrow() {
  const board = makeBoard({
    items: [
      {
        ...makeNote('a', 3),
        kind: 'arrow',
        label: '',
        from: { x: 0, y: 200 },
        to: { x: 100, y: 200 }
      }
    ]
  })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(
    board,
    (frame) => useCanvasStore.getState().applyFrame('b1', frame),
    { lagging: true }
  )
  client.applyOps.mockImplementation(host.applyOps)
  const mount = () =>
    render(
      <CanvasBoardIdContext.Provider value="b1">
        <ArrowEndHandles
          itemId="a"
          from={{ x: 0, y: 200 }}
          to={{ x: 100, y: 200 }}
          origin={{ x: 0, y: 200 }}
        />
      </CanvasBoardIdContext.Provider>
    )
  const nudge = (view: ReturnType<typeof mount>, name: string) =>
    act(async () => {
      fireEvent.keyDown(view.getByRole('button', { name }), { key: 'ArrowRight' })
    })
  return { host, mount, nudge }
}

it('holds the other end of the arrow until the first save has its receipt', async () => {
  const { host, mount, nudge } = renderLaggingArrow()
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  client.applyOps.mockImplementation(async (boardId, ops) => {
    await gate
    return host.applyOps(boardId, ops)
  })
  client.getBoard.mockImplementation(async () => host.snapshot())
  const view = mount()
  await nudge(view, 'Arrow end')
  await nudge(view, 'Arrow start')
  await act(async () => release())
  expect(host.current().items[0]).toMatchObject({ rev: 4, to: { x: 101, y: 200 } })
  expect(toast.error).not.toHaveBeenCalled()
})

it('keeps the fence across a remount and opens it once the stream reaches the saved rev', async () => {
  const { host, mount, nudge } = renderLaggingArrow()
  // The catch-up read never answers.
  client.getBoard.mockImplementation(() => new Promise(() => {}))
  const first = mount()
  await nudge(first, 'Arrow end')
  first.unmount()
  const second = mount()
  await nudge(second, 'Arrow end')
  expect(client.applyOps).toHaveBeenCalledTimes(1)
  await act(async () => host.deliver())
  await nudge(second, 'Arrow end')
  expect(host.current().items[0]).toMatchObject({ rev: 5, to: { x: 102, y: 200 } })
  expect(toast.error).not.toHaveBeenCalled()
})
