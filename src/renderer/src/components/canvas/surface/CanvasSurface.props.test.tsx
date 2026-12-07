// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type * as XyflowReact from '@xyflow/react'
import type { Node } from '@xyflow/react'

const flowProps = vi.hoisted((): { last: Record<string, unknown> | null } => ({ last: null }))
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof XyflowReact>()
  return {
    ...actual,
    ReactFlow: (props: Record<string, unknown>) => {
      flowProps.last = props
      return null
    }
  }
})
vi.mock('../toolbar/CanvasToolbar', () => ({ CanvasToolbar: () => null }))
vi.mock('./CanvasZoomControls', () => ({ CanvasZoomControls: () => null }))
vi.mock('../toolbar/use-canvas-shortcuts', () => ({ useCanvasShortcuts: () => {} }))
const focusCanvasBrowser = vi.hoisted(() => vi.fn())
vi.mock('../focus/focus-canvas-browser', () => ({ focusCanvasBrowser }))

const applyOps = vi.hoisted(() => vi.fn())
vi.mock('../state/canvas-board-client', () => ({ applyOps }))

const { CanvasSurface } = await import('./CanvasSurface')

const { forgetCanvasHistory } = await import('../undo/canvas-undo-history')

beforeEach(() => {
  forgetCanvasHistory('b1')
  focusCanvasBrowser.mockClear()
})
afterEach(cleanup)

describe('CanvasSurface flow wiring', () => {
  it('does not open the browser when a resize handle or control takes the double click', () => {
    render(<CanvasSurface boardId="b1" />)
    const node: Node = {
      id: 'browser',
      position: { x: 0, y: 0 },
      data: { kind: 'browser', itemId: 'browser' }
    }
    const onDoubleClick = flowProps.last?.onNodeDoubleClick
    if (typeof onDoubleClick !== 'function') {
      throw new Error('Missing node double-click handler')
    }
    const handle = document.createElement('div')
    handle.className = 'react-flow__resize-control'
    for (const target of [
      handle,
      document.createElement('input'),
      document.createElement('button')
    ]) {
      onDoubleClick({ target }, node)
    }
    expect(focusCanvasBrowser).not.toHaveBeenCalled()
    onDoubleClick({ target: document.createElement('div') }, node)
    expect(focusCanvasBrowser).toHaveBeenCalledWith('b1', 'browser')
  })
  // Deleting from the board is a PR 5 tool; React Flow's default Backspace would drop live cards
  // from the local view only, until the next rebuild brings them back.
  it('turns off the delete key', () => {
    render(<CanvasSurface boardId="b1" />)
    expect(flowProps.last).toMatchObject({ deleteKeyCode: null })
  })

  // XYFlow calls onNodeDragStop and then onSelectionDragStop for a selection-box drag.
  it('persists a selection-box drag exactly once', () => {
    applyOps.mockResolvedValue({ rev: 2, upserted: [], removed: [] })
    render(<CanvasSurface boardId="b1" />)
    const card: Node = {
      id: 'tw:9',
      position: { x: 3, y: 4 },
      data: {
        kind: 'agent',
        paneKey: 'tw:9',
        runKey: null,
        itemId: 'ci_1',
        itemRev: 4,
        ended: false,
        endedAt: null,
        fallbackTitle: 'tw:9',
        anchorsFrame: false,
        target: { kind: 'local' }
      }
    }
    const props = flowProps.last
    const onNode = props?.onNodeDragStop
    const onSelection = props?.onSelectionDragStop
    if (typeof onNode === 'function') {
      onNode(new MouseEvent('mouseup'), card, [card])
    }
    if (typeof onSelection === 'function') {
      onSelection(new MouseEvent('mouseup'), [card])
    }
    expect(applyOps).toHaveBeenCalledTimes(1)
  })
})
