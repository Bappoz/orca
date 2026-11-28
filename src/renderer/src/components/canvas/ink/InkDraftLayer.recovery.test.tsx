// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    screenToFlowPosition: (point: { x: number; y: number }) => point,
    getNodes: () => [],
    getZoom: () => 1
  }),
  ViewportPortal: ({ children }: { children: React.ReactNode }) => children
}))
import { InkDraftLayer } from './InkDraftLayer'
import { useCanvasStore } from '../state/canvas-store'
import { forgetCanvasHistory } from '../undo/canvas-undo-history'

function Drawing() {
  const root = React.useRef<HTMLDivElement>(null)
  return (
    <div ref={root}>
      <div className="react-flow__pane" data-testid="pane" />
      <InkDraftLayer root={root} boardId="b1" enabled eraser={false} />
    </div>
  )
}
beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
})
afterEach(cleanup)

it('drops a pending preview when a newer snapshot has already deleted the unseen item', async () => {
  const board = makeBoard()
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(board, () => {}, { lagging: true })
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const { container, getByTestId } = render(<Drawing />)
  const pane = getByTestId('pane')
  act(() =>
    pane.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        pointerType: 'mouse',
        isPrimary: true,
        pointerId: 1,
        button: 0,
        buttons: 1,
        clientX: 1
      })
    )
  )
  await act(async () =>
    pane.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        pointerType: 'mouse',
        isPrimary: true,
        pointerId: 1,
        button: 0,
        clientX: 10
      })
    )
  )
  expect(container.querySelector('svg path')).not.toBeNull()
  act(() =>
    useCanvasStore
      .getState()
      .applyFrame('b1', { type: 'snapshot', board: { ...host.snapshot(), rev: 7, items: [] } })
  )
  expect(container.querySelector('svg path')).toBeNull()
})
