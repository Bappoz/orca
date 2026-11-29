// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { applyOps, getBoard } from '../../state/canvas-board-client'
import { makeBoard, makeNote } from '../../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../../undo/fake-canvas-host.test-fixture'
import { CanvasBoardIdContext } from '../../focus/canvas-board-id'
import { useCanvasStore } from '../../state/canvas-store'
import { forgetCanvasHistory } from '../../undo/canvas-undo-history'
import { undoBoard } from '../../undo/canvas-undo-actions'
import { EndedAgentCard } from './EndedAgentCard'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../../state/canvas-board-client', () => client)
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({
    getNodes: () => [
      {
        id: 'live',
        position: { x: 196, y: 285 },
        width: 320,
        data: { kind: 'agent', itemId: 'pane' }
      }
    ]
  })
}))
afterEach(cleanup)

it('removes the ended pane and freezes its comments atomically, then undo restores both on its own board', async () => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  const board = makeBoard({
    items: [
      {
        ...makeNote('pane'),
        kind: 'pane',
        x: 196,
        y: 285,
        w: 320,
        endedAt: 1,
        pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'p' }
      },
      { ...makeNote('pin'), kind: 'comment', attachedTo: 'pane', resolved: false, thread: [] }
    ]
  })
  useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
  useCanvasStore.setState({ activeBoardId: 'other' })
  const host = createFakeCanvasHost(board, (frame) =>
    useCanvasStore.getState().applyFrame('b1', frame)
  )
  client.applyOps.mockImplementation(host.applyOps)
  client.getBoard.mockImplementation(async () => host.snapshot())
  const view = render(
    <CanvasBoardIdContext.Provider value="b1">
      <EndedAgentCard
        data={{
          kind: 'agent',
          paneKey: 'p',
          runKey: null,
          itemId: 'pane',
          itemRev: 1,
          ended: true,
          endedAt: 1,
          fallbackTitle: 'pane',
          anchorsFrame: false,
          target: { kind: 'local' }
        }}
      />
    </CanvasBoardIdContext.Provider>
  )
  await act(async () => {
    fireEvent.click(view.getByRole('button', { name: 'Remove' }))
  })
  expect(client.applyOps).toHaveBeenCalledWith('b1', [
    { op: 'update', id: 'pin', expectedRev: 1, patch: { attachedTo: null, x: 516, y: 285 } },
    { op: 'delete', id: 'pane', expectedRev: 1 }
  ])
  await undoBoard('b1')
  expect(host.current().items.find((item) => item.id === 'fake-1')).toMatchObject({
    kind: 'pane',
    x: 196,
    y: 285
  })
  expect(host.current().items.find((item) => item.id === 'pin')).toMatchObject({
    attachedTo: 'fake-1'
  })
})
