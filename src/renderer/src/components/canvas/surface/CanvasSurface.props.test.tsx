// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type * as XyflowReact from '@xyflow/react'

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

const { CanvasSurface } = await import('./CanvasSurface')

afterEach(cleanup)

describe('CanvasSurface flow wiring', () => {
  // Deleting from the board is a PR 5 tool; React Flow's default Backspace would drop live cards
  // from the local view only, until the next rebuild brings them back.
  it('turns off the delete key and persists selection drags', () => {
    render(<CanvasSurface boardId="b1" />)
    expect(flowProps.last).toMatchObject({ deleteKeyCode: null })
    expect(typeof flowProps.last?.onSelectionDragStop).toBe('function')
  })
})
