// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider } from '@xyflow/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard } from '../state/canvas-board.test-fixture'
import { makeInk } from '../ink/ink-item.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'
import { buildWhiteboardNodes } from '../whiteboard/whiteboard-nodes'
import { WHITEBOARD_NODE_TYPES } from '../whiteboard/whiteboard-node-types'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)
vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (_key: string, fallback: string, values?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => values?.[name] ?? '')
}))

import { CanvasPropertiesBar } from './CanvasPropertiesBar'
import { useCanvasStore } from '../state/canvas-store'
import { forgetCanvasHistory } from '../undo/canvas-undo-history'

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
beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
})
afterEach(cleanup)

function mount(locked = false) {
  const board = makeBoard({ items: [makeInk('ink', { locked })] })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const nodes = buildWhiteboardNodes(board.items).map((node) => ({ ...node, selected: true }))
  render(
    <TooltipProvider>
      <ReactFlowProvider>
        <div style={{ width: 800, height: 600 }}>
          <ReactFlow nodes={nodes} nodeTypes={WHITEBOARD_NODE_TYPES}>
            <CanvasPropertiesBar boardId="b1" root={{ current: document.createElement('div') }} />
          </ReactFlow>
        </div>
      </ReactFlowProvider>
    </TooltipProvider>
  )
  return host
}

describe('ink properties bar', () => {
  it('edits stroke and width with no fill controls and can reset to default stroke', async () => {
    const host = mount()
    const blue = await screen.findByRole('button', { name: 'Blue stroke' })
    expect(screen.queryByRole('button', { name: 'Green fill' })).toBeNull()
    expect(
      screen.getByRole('button', { name: '4 stroke width' }).getAttribute('aria-pressed')
    ).toBe('true')
    await act(async () => fireEvent.click(blue))
    expect(host.current().items[0]).toMatchObject({ stroke: 'blue' })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: '8 stroke width' })))
    expect(host.current().items[0]).toMatchObject({ stroke: 'blue', strokeWidth: 8 })
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Default stroke' })))
    expect(host.current().items[0]).toMatchObject({ stroke: 'default', strokeWidth: 8 })
  })

  it('offers only unlock for locked ink and restores styling controls after unlock', async () => {
    const host = mount(true)
    const unlock = await screen.findByRole('button', { name: 'Unlock' })
    expect(screen.queryByRole('button', { name: 'Blue stroke' })).toBeNull()
    expect(screen.queryByRole('button', { name: '8 stroke width' })).toBeNull()
    await act(async () => fireEvent.click(unlock))
    expect(host.current().items[0]).toMatchObject({ locked: false })
    expect(await screen.findByRole('button', { name: 'Blue stroke' })).toBeDefined()
  })
})
