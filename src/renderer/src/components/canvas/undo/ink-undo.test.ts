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

  it('undoes and redoes a partial-erase split batch in one step, restoring the identical original stroke', async () => {
    const board = makeBoard({
      items: [
        makeFrame('frame'),
        {
          id: 'arrow-1',
          kind: 'arrow',
          x: 0,
          y: 0,
          w: 0,
          h: 0,
          z: 2,
          frameId: null,
          from: { itemId: 'stroke-1' },
          to: { x: 300, y: 50 },
          label: '',
          author: { kind: 'user' },
          createdAt: 1,
          updatedAt: 1,
          rev: 1
        },
        {
          id: 'stroke-1',
          kind: 'ink',
          x: 10,
          y: 50,
          w: 100,
          h: 1,
          z: 1,
          frameId: 'frame',
          stroke: 'blue',
          strokeWidth: 8,
          points: [
            [0, 0, 0.2],
            [100, 0, 0.8]
          ],
          author: { kind: 'user' },
          createdAt: 1,
          updatedAt: 1,
          rev: 1
        }
      ]
    })
    useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
    const host = createFakeCanvasHost(board, (frame) =>
      useCanvasStore.getState().applyFrame('b1', frame)
    )
    client.applyOps.mockImplementation(host.applyOps)
    client.getBoard.mockImplementation(async () => host.snapshot())

    await applyUserOps('b1', [
      { op: 'update', id: 'arrow-1', expectedRev: 1, patch: { from: { x: 110, y: 50 } } },
      { op: 'delete', id: 'stroke-1', expectedRev: 1 },
      {
        op: 'create',
        item: {
          kind: 'ink',
          x: 10,
          y: 50,
          w: 30,
          h: 1,
          frameId: 'frame',
          stroke: 'blue',
          strokeWidth: 8,
          points: [
            [0, 0, 0.2],
            [30, 0, 0.38]
          ]
        }
      },
      {
        op: 'create',
        item: {
          kind: 'ink',
          x: 80,
          y: 50,
          w: 30,
          h: 1,
          frameId: 'frame',
          stroke: 'blue',
          strokeWidth: 8,
          points: [
            [0, 0, 0.62],
            [30, 0, 0.8]
          ]
        }
      }
    ])
    expect(host.current().items.filter((item) => item.kind === 'ink')).toHaveLength(2)

    await undoBoard('b1')
    const restored = host.current().items.filter((item) => item.kind === 'ink')
    expect(restored).toHaveLength(1)
    expect(restored[0]).toMatchObject({
      x: 10,
      y: 50,
      w: 100,
      h: 1,
      frameId: 'frame',
      stroke: 'blue',
      strokeWidth: 8,
      points: [
        [0, 0, 0.2],
        [100, 0, 0.8]
      ]
    })
    expect(host.current().items.find((item) => item.id === 'arrow-1')).toMatchObject({
      from: { itemId: restored[0].id }
    })

    await redoBoard('b1')
    expect(host.current().items.filter((item) => item.kind === 'ink')).toHaveLength(2)
    expect(host.current().items.find((item) => item.id === 'arrow-1')).toMatchObject({
      from: { x: 110, y: 50 }
    })

    await undoBoard('b1')
    const restoredAgain = host.current().items.filter((item) => item.kind === 'ink')
    expect(restoredAgain).toHaveLength(1)
    expect(restoredAgain[0]).toMatchObject({
      x: 10,
      y: 50,
      w: 100,
      h: 1,
      frameId: 'frame',
      stroke: 'blue',
      strokeWidth: 8,
      points: [
        [0, 0, 0.2],
        [100, 0, 0.8]
      ]
    })
    expect(host.current().items.find((item) => item.id === 'arrow-1')).toMatchObject({
      from: { itemId: restoredAgain[0].id }
    })
  })
})
