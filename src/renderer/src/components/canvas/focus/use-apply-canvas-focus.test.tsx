// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'

const fitView = vi.hoisted(() => vi.fn(async (_options?: unknown) => true))
vi.mock('@xyflow/react', () => ({ useReactFlow: () => ({ fitView }) }))
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const { usePendingCanvasFocus } = await import('./canvas-focus-request')
const { useApplyCanvasFocus, FOCUS_NODE_WAIT_MS } = await import('./use-apply-canvas-focus')

/** Node ids resolve to themselves; the surface also maps pane item ids to their node. */
function ids(...nodeIds: string[]): ReadonlyMap<string, string> {
  return new Map(nodeIds.map((id) => [id, id]))
}

beforeEach(() => {
  vi.useFakeTimers()
  fitView.mockClear()
  toast.error.mockClear()
  usePendingCanvasFocus.setState({ request: null })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useApplyCanvasFocus', () => {
  it('fits the requested node once and ignores other boards', () => {
    usePendingCanvasFocus.getState().set({ boardId: 'b1', nodeId: 'tc:c', seq: 1 })
    renderHook(() => useApplyCanvasFocus('b2', ids('tc:c')))
    expect(fitView).not.toHaveBeenCalled()
    const { rerender } = renderHook(({ ids }) => useApplyCanvasFocus('b1', ids), {
      initialProps: { ids: ids() }
    })
    expect(fitView).not.toHaveBeenCalled()
    rerender({ ids: ids('tc:c') })
    rerender({ ids: ids('tc:c') })
    expect(fitView).toHaveBeenCalledTimes(1)
    expect(fitView).toHaveBeenCalledWith(
      expect.objectContaining({ nodes: [{ id: 'tc:c' }], maxZoom: 1 })
    )
    expect(usePendingCanvasFocus.getState().request).toBeNull()
  })

  it('fits the whole board when no node is named', () => {
    usePendingCanvasFocus.getState().set({ boardId: 'b1', nodeId: null, seq: 1 })
    renderHook(() => useApplyCanvasFocus('b1', ids()))
    expect(fitView).toHaveBeenCalledTimes(1)
    expect(fitView.mock.calls[0]?.[0]).not.toHaveProperty('nodes')
  })

  it('says the item is not on the board when it never shows up', () => {
    usePendingCanvasFocus.getState().set({ boardId: 'b1', nodeId: 'ghost', seq: 1 })
    renderHook(() => useApplyCanvasFocus('b1', ids()))
    act(() => vi.advanceTimersByTime(FOCUS_NODE_WAIT_MS))
    expect(fitView).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith('That item is not on this board.')
    expect(usePendingCanvasFocus.getState().request).toBeNull()
  })

  it('fits the node of a pane item named by its item id', () => {
    usePendingCanvasFocus.getState().set({ boardId: 'b1', nodeId: 'ci_p', seq: 1 })
    renderHook(() =>
      useApplyCanvasFocus(
        'b1',
        new Map([
          ['tc:c', 'tc:c'],
          ['ci_p', 'tc:c']
        ])
      )
    )
    expect(fitView).toHaveBeenCalledWith(expect.objectContaining({ nodes: [{ id: 'tc:c' }] }))
  })
})
