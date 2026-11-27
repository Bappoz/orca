import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { applyOps, getBoard } from '../state/canvas-board-client'
import { makeBoard, makeFrame } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from './fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({
  applyOps: vi.fn<typeof applyOps>(),
  getBoard: vi.fn<typeof getBoard>()
}))
vi.mock('../state/canvas-board-client', () => client)

import { useCanvasStore } from '../state/canvas-store'
import { applyUserOps } from './apply-user-ops'
import { undoBoard, redoBoard } from './canvas-undo-actions'
import { forgetCanvasHistory } from './canvas-undo-history'

beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
  client.applyOps.mockReset()
  client.getBoard.mockReset()
})

describe('ink undo defaults', () => {
  it('undoes the first width change to 4 and preserves create, move and stroke undo/redo', async () => {
    const board = makeBoard({ items: [makeFrame('frame')] })
    useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
    const host = createFakeCanvasHost(board, (frame) =>
      useCanvasStore.getState().applyFrame('b1', frame)
    )
    client.applyOps.mockImplementation(host.applyOps)
    client.getBoard.mockImplementation(async () => host.snapshot())
    const created = await applyUserOps('b1', [
      {
        op: 'create',
        item: {
          kind: 'ink',
          x: 10,
          y: 20,
          w: 30,
          h: 40,
          frameId: 'frame',
          points: [
            [0, 0, 0.25],
            [30, 40, 0.75]
          ]
        }
      }
    ])
    const id = created.upserted[0].id
    await applyUserOps('b1', [{ op: 'update', id, expectedRev: 1, patch: { x: 50, y: 60 } }])
    await applyUserOps('b1', [{ op: 'update', id, expectedRev: 2, patch: { stroke: 'red' } }])
    await applyUserOps('b1', [{ op: 'update', id, expectedRev: 3, patch: { strokeWidth: 8 } }])
    await undoBoard('b1')
    expect(host.current().items.find((item) => item.id === id)).toMatchObject({
      x: 50,
      y: 60,
      stroke: 'red',
      strokeWidth: 4
    })
    await undoBoard('b1')
    expect(host.current().items.find((item) => item.id === id)).toMatchObject({
      stroke: 'default',
      strokeWidth: 4
    })
    await undoBoard('b1')
    expect(host.current().items.find((item) => item.id === id)).toMatchObject({
      x: 10,
      y: 20,
      frameId: 'frame'
    })
    await undoBoard('b1')
    expect(host.current().items.map((item) => item.id)).toEqual(['frame'])
    await redoBoard('b1')
    await redoBoard('b1')
    await redoBoard('b1')
    await redoBoard('b1')
    expect(host.current().items.find((item) => item.kind === 'ink')).toMatchObject({
      x: 50,
      y: 60,
      frameId: 'frame',
      stroke: 'red',
      strokeWidth: 8,
      points: [
        [0, 0, 0.25],
        [30, 40, 0.75]
      ]
    })
  })
})
