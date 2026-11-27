import { describe, expect, it, vi } from 'vitest'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeFrame, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from '../undo/fake-canvas-host.test-fixture'
import { makeInk } from '../ink/ink-item.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)

import { useCanvasStore } from '../state/canvas-store'
import { undoBoard } from '../undo/canvas-undo-actions'
import { deleteWhiteboardOps } from './delete-whiteboard-ops'
import { deleteWhiteboardSelection } from './delete-whiteboard-selection'

describe('deleting ink', () => {
  it('removes a selected stroke and undo restores its points and frame', async () => {
    const ink = makeInk('i', { x: 10, y: 20, frameId: 'f' })
    const board = makeBoard({ items: [makeFrame('f'), ink] })
    useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
    const host = createFakeCanvasHost(board, (frame) =>
      useCanvasStore.getState().applyFrame('b1', frame)
    )
    client.applyOps.mockImplementation(host.applyOps)
    client.getBoard.mockImplementation(async () => host.snapshot())
    await deleteWhiteboardSelection('b1', ['i'])
    expect(host.current().items.map((item) => item.id)).toEqual(['f'])
    await undoBoard('b1')
    expect(host.current().items[1]).toMatchObject({
      kind: 'ink',
      x: 10,
      y: 20,
      frameId: 'f',
      points: [
        [0, 0],
        [100, 0]
      ]
    })
  })
})

describe('deleteWhiteboardOps', () => {
  it('releases a frame’s members before deleting the frame, in one batch', () => {
    const frame = makeFrame('f')
    const member = { ...makeNote('m', 3), frameId: 'f' }
    expect(deleteWhiteboardOps([frame, member], ['f'])).toEqual([
      { op: 'update', id: 'm', expectedRev: 3, patch: { frameId: null } },
      { op: 'delete', id: 'f', expectedRev: 1 }
    ])
  })

  it('skips locked items', () => {
    const locked = { ...makeNote('l'), locked: true }
    expect(deleteWhiteboardOps([locked, makeNote('n', 2)], ['l', 'n'])).toEqual([
      { op: 'delete', id: 'n', expectedRev: 2 }
    ])
  })

  it('does not release a member that is deleted with its frame', () => {
    const member = { ...makeNote('m'), frameId: 'f' }
    expect(deleteWhiteboardOps([makeFrame('f'), member], ['f', 'm'])).toEqual([
      { op: 'delete', id: 'm', expectedRev: 1 },
      { op: 'delete', id: 'f', expectedRev: 1 }
    ])
  })
})
