// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { toast } from 'sonner'
import { serializeRemoteRuntimeRpcRequest } from '../../../../../shared/remote-runtime/remote-runtime-memory-limits'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard } from '../state/canvas-board.test-fixture'
import { makeInk } from './ink-item.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('sonner', () => ({ toast: { info: vi.fn(), error: vi.fn() } }))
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
import { undoBoard } from '../undo/canvas-undo-actions'
import { deleteWhiteboardSelection } from '../whiteboard/delete-whiteboard-selection'

function Drawing() {
  const root = React.useRef<HTMLDivElement>(null)
  return (
    <div ref={root}>
      <div className="react-flow__pane" data-testid="pane" />
      <InkDraftLayer root={root} boardId="b1" enabled eraser />
    </div>
  )
}
beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
  vi.mocked(toast.info).mockClear()
  vi.mocked(toast.error).mockClear()
})
afterEach(cleanup)

function setup() {
  const points: [number, number, number][] = Array.from({ length: 2000 }, (_, i) => [
    i / 10,
    0,
    0.75
  ])
  const board = makeBoard({
    items: Array.from({ length: 50 }, (_, i) =>
      makeInk(`ink-${i}`, {
        y: i * 20,
        z: i,
        w: 199.9,
        points
      })
    )
  })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  const bytes: number[] = []
  client.applyOps.mockImplementation((boardId, ops) => {
    const request = serializeRemoteRuntimeRpcRequest({
      requestId: 'request-1',
      deviceToken: 'device-token',
      method: 'canvas.apply',
      params: { boardId, ops },
      maxBytes: 786304
    })
    bytes.push(Buffer.byteLength(request, 'utf8'))
    return host.applyOps(boardId, ops)
  })
  client.getBoard.mockImplementation(async () => host.snapshot())
  return { host, bytes }
}

describe('undo-safe ink deletion', () => {
  it('caps an erase before the paired undo request limit, toasts and restores every erased point', async () => {
    const { host, bytes } = setup()
    const { getByTestId } = render(<Drawing />)
    const pane = getByTestId('pane')
    for (const [type, y] of [
      ['pointerdown', 0],
      ['pointermove', 1000],
      ['pointerup', 1000]
    ] satisfies [string, number][]) {
      await act(async () =>
        pane.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
            clientX: 50,
            clientY: y
          })
        )
      )
    }
    expect(host.current().items.map((item) => item.id)).toContain('ink-49')
    expect(host.current().items.map((item) => item.id)).not.toContain('ink-0')
    expect(host.current().items.length).toBeGreaterThan(50)
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('undo size limit'))
    await act(async () => undoBoard('b1'))
    const restoredItems = host.current().items
    expect(restoredItems).toHaveLength(50)
    for (const item of restoredItems) {
      if (item.kind !== 'ink') {
        throw new Error('Expected only ink strokes after undo')
      }
      expect(item.points).toHaveLength(2000)
      expect(item.points[0]).toEqual([0, 0, 0.75])
      expect(item.points[1999]).toEqual([199.9, 0, 0.75])
    }
    expect(bytes.length).toBeGreaterThanOrEqual(2)
    expect(bytes.every((size) => size <= 786304)).toBe(true)
    console.info('Paired erase/undo encoded request bytes:', bytes)
  })

  it('refuses an oversized Delete selection before changing the board', async () => {
    const { host, bytes } = setup()
    await deleteWhiteboardSelection(
      'b1',
      Array.from({ length: 50 }, (_, i) => `ink-${i}`)
    )
    expect(host.current().items).toHaveLength(50)
    expect(bytes).toEqual([])
    expect(toast.info).toHaveBeenCalledWith(expect.any(String))
  })
})
