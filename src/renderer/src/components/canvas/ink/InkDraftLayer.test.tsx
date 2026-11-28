// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeFrame } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x: x / 2, y: y / 2 }),
    getNodes: () => [],
    getZoom: () => 2
  }),
  ViewportPortal: ({ children }: { children: React.ReactNode }) => children
}))

import { InkDraftLayer } from './InkDraftLayer'
import { useCanvasStore } from '../state/canvas-store'
import { forgetCanvasHistory } from '../undo/canvas-undo-history'
import { undoBoard } from '../undo/canvas-undo-actions'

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
  client.applyOps.mockReset()
  client.getBoard.mockReset()
})
afterEach(cleanup)

function setup() {
  const board = makeBoard({
    items: [
      makeFrame('outer', { w: 100, h: 100 }),
      makeFrame('inner', { x: 10, y: 10, w: 20, h: 20 })
    ]
  })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const { getByTestId } = render(<Drawing />)
  const pane = getByTestId('pane')
  const send = (type: string, x: number, y: number, pressure: number) => {
    pane.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        pointerType: 'pen',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
        clientX: x,
        clientY: y,
        pressure
      })
    )
  }
  return { send, host }
}

describe('ink draft commit', () => {
  it('creates one normalized stroke in the frame containing its bbox centre through the undo path', async () => {
    const { send, host } = setup()
    act(() => send('pointerdown', 20, 20, 0.25))
    act(() => send('pointermove', 40, 40, 0.75))
    await act(async () => send('pointerup', 60, 60, 0))
    expect(client.applyOps.mock.calls).toEqual([
      [
        'b1',
        [
          {
            op: 'create',
            item: {
              kind: 'ink',
              x: 10,
              y: 10,
              w: 20,
              h: 20,
              points: [
                [0, 0, 0.25],
                [20, 20, 0.75]
              ],
              frameId: 'inner'
            }
          }
        ]
      ]
    ])
    await act(async () => undoBoard('b1'))
    expect(host.current().items.map((item) => item.id)).toEqual(['outer', 'inner'])
  })

  it('commits a tap as a dot but discards a cancelled draft', async () => {
    const { send } = setup()
    act(() => {
      send('pointerdown', 0, 0, 0.5)
      send('pointercancel', 5, 5, 0)
    })
    act(() => send('pointerdown', 20, 40, 0.5))
    await act(async () => send('pointerup', 20, 40, 0))
    expect(client.applyOps.mock.calls).toEqual([
      [
        'b1',
        [
          {
            op: 'create',
            item: {
              kind: 'ink',
              x: 10,
              y: 20,
              w: 1,
              h: 1,
              points: [[0, 0, 0.5]],
              frameId: 'inner'
            }
          }
        ]
      ]
    ])
  })
})
