// @vitest-environment happy-dom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { NodeChangeset, ReactFlowProvider, type Node } from '@xyflow/react'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import type * as CanvasStoreModule from '../state/canvas-store'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'

const calls = vi.hoisted(() => ({
  applyOps: vi.fn(),
  report: vi.fn()
}))
vi.mock('../undo/apply-user-ops', () => ({ applyUserOps: calls.applyOps }))
vi.mock('../state/canvas-store', async (importOriginal) => ({
  ...(await importOriginal<typeof CanvasStoreModule>()),
  reportCanvasFailure: calls.report
}))
vi.mock('./use-run-graph-subscriptions', () => ({ useRunGraphSubscriptions: () => {} }))

const { useLiveLayer } = await import('./use-live-layer')

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const wrapper = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <ReactFlowProvider>{children}</ReactFlowProvider>
)
const note = (id: string, x: number, y: number): CanvasItem => ({ ...makeNote(id, 2), x, y })

function dropAt(
  hook: { current: ReturnType<typeof useLiveLayer> },
  id: string,
  position: { x: number; y: number }
): Node[] {
  act(() =>
    hook.current.onNodesChange(
      new NodeChangeset([{ type: 'position', id, position, dragging: false }])
    )
  )
  return hook.current.nodes.filter((node) => node.id === id)
}
type Hook = { current: ReturnType<typeof useLiveLayer> }
const mouse = (): MouseEvent => new MouseEvent('mouseup')
function stop(hook: Hook, dragged: Node[]): void {
  const [first] = dragged
  if (!first) {
    throw new Error('no dragged node')
  }
  act(() => hook.current.onNodeDragStop(mouse(), first, dragged))
}
function start(hook: Hook, dragged: Node[]): void {
  const [first] = dragged
  if (!first) {
    throw new Error('no dragged node')
  }
  act(() => hook.current.onNodeDragStart(mouse(), first, dragged))
}
const positionOf = (hook: { current: ReturnType<typeof useLiveLayer> }, id: string) =>
  hook.current.nodes.find((node) => node.id === id)?.position

describe('useLiveLayer drag persistence', () => {
  it('keeps a node a newer drag has started on when an earlier drop fails', async () => {
    let rejectFirst: (reason: unknown) => void = () => {}
    calls.applyOps.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (rejectFirst = reject))
    )
    const board = makeBoard({ items: [note('a', 0, 0)] })
    const { result } = renderHook(() => useLiveLayer(board), { wrapper })
    const first = dropAt(result, 'a', { x: 5, y: 5 })
    stop(result, first)
    start(result, first)
    act(() =>
      result.current.onNodesChange(
        new NodeChangeset([
          { type: 'position', id: 'a', position: { x: 70, y: 70 }, dragging: true }
        ])
      )
    )
    await act(async () => rejectFirst(new Error('rejected')))
    expect(positionOf(result, 'a')).toEqual({ x: 70, y: 70 })
  })

  it('gives ownership back when a started drag is aborted without a drop', async () => {
    let rejectFirst: (reason: unknown) => void = () => {}
    calls.applyOps.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (rejectFirst = reject))
    )
    const board = makeBoard({ items: [note('a', 0, 0)] })
    const { result } = renderHook(() => useLiveLayer(board), { wrapper })
    const first = dropAt(result, 'a', { x: 5, y: 5 })
    stop(result, first)
    start(result, first)
    act(() =>
      result.current.onNodesChange(
        new NodeChangeset([
          { type: 'position', id: 'a', position: { x: 70, y: 70 }, dragging: true }
        ])
      )
    )
    act(() =>
      result.current.onNodesChange(
        new NodeChangeset([
          { type: 'position', id: 'a', position: { x: 5, y: 5 }, dragging: false }
        ])
      )
    )
    await act(async () => rejectFirst(new Error('rejected')))
    expect(positionOf(result, 'a')).toEqual({ x: 0, y: 0 })
  })

  it('writes a multi-node drop once through onNodeDragStop', () => {
    calls.applyOps.mockResolvedValue({})
    const board = makeBoard({ items: [note('a', 0, 0), note('b', 300, 0)] })
    const { result } = renderHook(() => useLiveLayer(board), { wrapper })
    const dragged = [...dropAt(result, 'a', { x: 5, y: 5 }), ...dropAt(result, 'b', { x: 9, y: 9 })]
    stop(result, dragged)
    expect(calls.applyOps).toHaveBeenCalledTimes(1)
    expect(calls.applyOps.mock.calls[0]?.[1]).toHaveLength(2)
  })

  it('refuses an oversized frame move and puts the frame back', () => {
    const frame: CanvasItem = {
      ...makeNote('f', 2),
      kind: 'frame',
      title: '',
      x: 0,
      y: 0,
      w: 5000,
      h: 5000
    }
    const members = Array.from({ length: 200 }, (_, index) => ({
      ...note(`m${index}`, 10, 10),
      frameId: 'f'
    }))
    const board = makeBoard({ items: [frame, ...members] })
    const { result } = renderHook(() => useLiveLayer(board), { wrapper })
    const dragged = dropAt(result, 'f', { x: 400, y: 400 })
    stop(result, dragged)
    expect(calls.applyOps).not.toHaveBeenCalled()
    expect(calls.report).toHaveBeenCalledTimes(1)
    expect(positionOf(result, 'f')).toEqual({ x: 0, y: 0 })
  })

  it('does not roll a failed drop back over a newer drop of the same node', async () => {
    let rejectFirst: (reason: unknown) => void = () => {}
    calls.applyOps
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (rejectFirst = reject)))
      .mockResolvedValue({})
    const board = makeBoard({ items: [note('a', 0, 0)] })
    const { result } = renderHook(() => useLiveLayer(board), { wrapper })
    const first = dropAt(result, 'a', { x: 5, y: 5 })
    stop(result, first)
    const second = dropAt(result, 'a', { x: 50, y: 50 })
    stop(result, second)
    await act(async () => rejectFirst(new Error('stale')))
    expect(positionOf(result, 'a')).toEqual({ x: 50, y: 50 })
  })
})
