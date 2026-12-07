// @vitest-environment happy-dom
import React from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import {
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useReactFlowStoreApi,
  type ReactFlowInstance
} from '@xyflow/react'
import { useAppStore } from '@/store'
import { buildWhiteboardNodes } from '../whiteboard/whiteboard-nodes'
import { WHITEBOARD_NODE_TYPES, type WhiteboardNode } from '../whiteboard/whiteboard-node-types'
import { reuseStableNodes } from '../live/reuse-stable-nodes'
import { makeInk } from './ink-item.test-fixture'
import * as strokePath from './ink-stroke-path'
import {
  clearInkErasePreviews,
  setInkErasePreviews,
  useInkErasePreview
} from './ink-erase-preview-store'

type Flow = ReactFlowInstance<WhiteboardNode>
type ViewportStore = ReturnType<typeof useReactFlowStoreApi>['viewportStore']
type Ready = (flow: Flow, viewport: ViewportStore) => void
function Capture({ ready }: { ready: Ready }) {
  const flow = useReactFlow<WhiteboardNode>()
  const { viewportStore } = useReactFlowStoreApi()
  React.useEffect(() => ready(flow, viewportStore), [flow, ready, viewportStore])
  return null
}

function Scene({ nodes, ready }: { nodes: WhiteboardNode[]; ready: Ready }) {
  const epoch = useAppStore((state) => state.agentStatusEpoch)
  return (
    <div data-status-epoch={epoch} style={{ width: 800, height: 600 }}>
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          nodeTypes={WHITEBOARD_NODE_TYPES}
          onlyRenderVisibleElements={false}
        >
          <Capture ready={ready} />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  )
}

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
afterEach(() => {
  useInkErasePreview.setState(useInkErasePreview.getInitialState(), true)
  cleanup()
  vi.restoreAllMocks()
})

// RO10: a wrong viewport-hook export escaped geometry tests; status/zoom must not rebuild every outline.
describe('ink node render contract', () => {
  it('mounts 64 real ink nodes and preserves outlines through status, snapshot, zoom and selection updates', async () => {
    const outline = vi.spyOn(strokePath, 'inkOutlinePath')
    const items = Array.from({ length: 64 }, (_, index) =>
      makeInk(`ink-${index}`, { y: index * 5 })
    )
    const nodes = buildWhiteboardNodes(items)
    const api: { current: { flow: Flow; viewport: ViewportStore } | null } = { current: null }
    const ready: Ready = (flow, viewport): void => {
      api.current = { flow, viewport }
    }
    const view = render(<Scene nodes={nodes} ready={ready} />)
    expect(outline).toHaveBeenCalledTimes(64)
    act(() => useAppStore.setState((state) => ({ agentStatusEpoch: state.agentStatusEpoch + 1 })))
    const rebuilt = reuseStableNodes(nodes, buildWhiteboardNodes(structuredClone(items)))
    view.rerender(<Scene nodes={rebuilt} ready={ready} />)
    expect(outline).toHaveBeenCalledTimes(64)
    const mounted = api.current
    if (!mounted) {
      throw new Error('Real React Flow API was not mounted')
    }
    act(() => mounted.viewport.setState({ transform: [20, 30, 0.25] }))
    act(() => mounted.viewport.setState({ transform: [40, 50, 4] }))
    expect(outline).toHaveBeenCalledTimes(64)
    act(() =>
      mounted.flow.setNodes((current) =>
        current.map((node) => (node.id === 'ink-0' ? { ...node, selected: true } : node))
      )
    )
    expect(outline).toHaveBeenCalledTimes(64)
    act(() =>
      setInkErasePreviews({
        'ink-0': [
          [
            [0, 0],
            [40, 0]
          ],
          [
            [60, 0],
            [100, 0]
          ]
        ]
      })
    )
    // Only ink-0 rebuilds its 2 preview fragment outlines; the other 63 strokes never re-render.
    expect(outline).toHaveBeenCalledTimes(66)
    act(() => clearInkErasePreviews(['ink-0']))
    expect(outline).toHaveBeenCalledTimes(66)
  })
})
