// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x: x / 2, y: y / 2 }),
    getZoom: () => 2,
    getNodes: () => []
  }),
  ViewportPortal: ({ children }: { children: React.ReactNode }) => children
}))

import { ArrowDraftLayer } from './ArrowDraftLayer'
import { useCanvasStore } from '../state/canvas-store'
import { forgetCanvasHistory } from '../undo/canvas-undo-history'
import { undoBoard } from '../undo/canvas-undo-actions'

function Drawing() {
  const root = React.useRef<HTMLDivElement>(null)
  return (
    <div ref={root}>
      <div className="react-flow__pane" data-testid="pane" />
      <ArrowDraftLayer root={root} boardId="b1" enabled />
    </div>
  )
}

beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
})
afterEach(cleanup)

it('discards cancelled and short drags, then creates and selects one bound arrow through undo', async () => {
  const board = makeBoard({ items: [makeNote('n')] })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  useCanvasStore.setState({ activeBoardId: 'b1', activeTool: 'arrow' })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const { getByTestId } = render(<Drawing />)
  const send = (type: string, x: number, y: number) =>
    getByTestId('pane').dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        clientX: x,
        clientY: y
      })
    )
  act(() => {
    send('pointerdown', 20, 20)
    send('pointercancel', 600, 400)
  })
  await act(async () => {
    send('pointerdown', 500, 500)
    send('pointerup', 504, 500)
  })
  await act(async () => {
    send('pointerdown', 20, 20)
    send('pointerup', 600, 400)
  })
  expect(client.applyOps.mock.calls).toEqual([
    [
      'b1',
      [
        {
          op: 'create',
          item: { kind: 'arrow', from: { itemId: 'n' }, to: { x: 300, y: 200 }, label: '' }
        }
      ]
    ]
  ])
  const created = host.current().items.find((item) => item.kind === 'arrow')
  expect(created).toMatchObject({ from: { itemId: 'n' }, to: { x: 300, y: 200 } })
  expect(useCanvasStore.getState()).toMatchObject({
    activeTool: 'select',
    pendingSelectId: created?.id
  })
  await act(async () => undoBoard('b1'))
  expect(host.current().items.map((item) => item.id)).toEqual(['n'])
})
