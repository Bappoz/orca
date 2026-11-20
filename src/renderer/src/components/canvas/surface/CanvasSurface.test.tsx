// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

vi.mock('../toolbar/CanvasToolbar', () => ({ CanvasToolbar: () => null }))
vi.mock('./CanvasZoomControls', () => ({ CanvasZoomControls: () => null }))
vi.mock('../toolbar/use-canvas-shortcuts', () => ({ useCanvasShortcuts: () => {} }))

beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
  )
})
afterEach(cleanup)

const { CanvasSurface } = await import('./CanvasSurface')

describe('CanvasSurface theme', () => {
  // A .dark class on the flow would redeclare the built-in dark tokens there and hide a plugin theme
  // that paints its tokens on <html>; the surface must inherit the app's tokens instead.
  it('does not force a colour mode class onto the flow', () => {
    document.documentElement.classList.add('dark')
    const { container } = render(<CanvasSurface boardId="b1" />)
    const flow = container.querySelector('.react-flow')
    expect(flow).not.toBeNull()
    expect(flow?.classList.contains('dark')).toBe(false)
    expect(flow?.classList.contains('light')).toBe(false)
  })
})
