// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type * as XyflowReact from '@xyflow/react'
import { ReactFlowProvider, type Node, type OnResizeEnd, type OnResizeStart } from '@xyflow/react'
import { CanvasBoardIdContext } from '../focus/canvas-board-id'

const resizer = vi.hoisted((): { start: OnResizeStart | null; end: OnResizeEnd | null } => ({
  start: null,
  end: null
}))
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof XyflowReact>()
  return {
    ...actual,
    NodeResizer: (props: { onResizeStart?: OnResizeStart; onResizeEnd?: OnResizeEnd }) => {
      resizer.start = props.onResizeStart ?? null
      resizer.end = props.onResizeEnd ?? null
      return null
    }
  }
})
vi.mock('../state/canvas-board-client', () => ({ applyOps: vi.fn() }))
vi.mock('../state/canvas-store', () => ({ reportCanvasFailure: vi.fn() }))

const { NodeResizeHandles } = await import('./NodeResizeHandles')
const { claimGeometry, registerGeometryRestorer, rollbackGeometry } =
  await import('../live/geometry-rollback')

afterEach(cleanup)

const nodes: Node[] = [
  { id: 'f', position: { x: 0, y: 0 }, data: {} },
  { id: 'c', position: { x: 5, y: 5 }, data: {}, parentId: 'f' }
]
// The handlers ignore the D3 drag event; any value stands in for it.
const dragEvent = expect.anything()
const params = { x: 0, y: 0, width: 10, height: 10, direction: [1, 1] }

function mount(): { unmount: () => void } {
  return render(
    <ReactFlowProvider initialNodes={nodes}>
      <CanvasBoardIdContext.Provider value="b1">
        <NodeResizeHandles nodeId="f" rev={1} selected />
      </CanvasBoardIdContext.Provider>
    </ReactFlowProvider>
  )
}

describe('NodeResizeHandles geometry ownership', () => {
  it('owns the frame and its children from resize start, so an earlier failure keeps them', () => {
    const restore = vi.fn()
    const unregister = registerGeometryRestorer('b1', restore)
    const earlier = claimGeometry('b1', ['f', 'c'])
    mount()
    resizer.start?.(dragEvent, params)
    rollbackGeometry('b1', earlier)
    expect(restore).not.toHaveBeenCalled()
    unregister()
  })

  it('gives ownership back when the resize is cancelled by unmount', () => {
    const restore = vi.fn()
    const unregister = registerGeometryRestorer('b1', restore)
    const earlier = claimGeometry('b1', ['f', 'c'])
    const view = mount()
    resizer.start?.(dragEvent, params)
    view.unmount()
    rollbackGeometry('b1', earlier)
    expect(restore).toHaveBeenCalledWith(new Set(['f', 'c']))
    unregister()
  })
})
