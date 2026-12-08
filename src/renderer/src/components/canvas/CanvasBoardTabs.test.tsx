// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { useCanvasStore } from './state/canvas-store'
import { CanvasBoardTabs } from './CanvasBoardTabs'

beforeEach(() => {
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
})

afterEach(cleanup)

describe('CanvasBoardTabs', () => {
  it('consumes vertical wheel events in a non-passive listener so one deltaY scrolls once', () => {
    const boards = Array.from({ length: 10 }, (_, index) => ({
      id: `b${index + 1}`,
      name: `Board ${index + 1}`,
      updatedAt: index + 1,
      itemCount: 0,
      runCount: 0
    }))
    useCanvasStore.setState({
      boards,
      openBoardIds: boards.map((board) => board.id),
      activeBoardId: 'b1'
    })

    render(<CanvasBoardTabs onCreate={() => {}} />)

    const tablist = screen.getByRole('tablist')
    Object.defineProperty(tablist, 'clientWidth', { value: 300, configurable: true })
    Object.defineProperty(tablist, 'scrollWidth', { value: 1200, configurable: true })
    tablist.scrollLeft = 0

    const vertical = new WheelEvent('wheel', { deltaY: 200, cancelable: true, bubbles: true })
    const allowDefault = tablist.dispatchEvent(vertical)
    if (allowDefault) {
      tablist.scrollLeft += vertical.deltaY
    }
    expect(vertical.defaultPrevented).toBe(true)
    expect(tablist.scrollLeft).toBe(200)

    const lineWheel = new WheelEvent('wheel', {
      deltaY: 2,
      deltaMode: WheelEvent.DOM_DELTA_LINE,
      cancelable: true,
      bubbles: true
    })
    tablist.dispatchEvent(lineWheel)
    expect(lineWheel.defaultPrevented).toBe(true)
    expect(tablist.scrollLeft).toBe(232)

    const horizontal = new WheelEvent('wheel', {
      deltaX: 50,
      deltaY: 0,
      cancelable: true,
      bubbles: true
    })
    tablist.dispatchEvent(horizontal)
    expect(horizontal.defaultPrevented).toBe(false)
    expect(tablist.scrollLeft).toBe(232)
  })
})
