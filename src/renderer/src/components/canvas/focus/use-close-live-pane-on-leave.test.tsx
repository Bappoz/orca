// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useCanvasLivePane } from './canvas-live-pane'
import { useCloseLivePaneOnLeave } from './use-close-live-pane-on-leave'

afterEach(() => useCanvasLivePane.getState().close())

describe('useCloseLivePaneOnLeave', () => {
  it('closes the live pane when the surface unmounts (leaving the Canvas view)', () => {
    useCanvasLivePane.getState().open('b1', 'n1')
    const { unmount } = renderHook(() => useCloseLivePaneOnLeave('b1'))
    expect(useCanvasLivePane.getState().live).not.toBeNull()
    unmount()
    expect(useCanvasLivePane.getState().live).toBeNull()
  })

  it('closes it when the board changes', () => {
    useCanvasLivePane.getState().open('b1', 'n1')
    const { rerender } = renderHook(({ id }) => useCloseLivePaneOnLeave(id), {
      initialProps: { id: 'b1' }
    })
    rerender({ id: 'b2' })
    expect(useCanvasLivePane.getState().live).toBeNull()
  })

  it('leaves a pane live on another board alone', () => {
    useCanvasLivePane.getState().open('b2', 'n1')
    const { unmount } = renderHook(() => useCloseLivePaneOnLeave('b1'))
    unmount()
    expect(useCanvasLivePane.getState().live).toEqual({ boardId: 'b2', nodeId: 'n1' })
  })
})
