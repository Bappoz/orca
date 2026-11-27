import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { applyOps } from '../state/canvas-board-client'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { createFakeCanvasHost } from './fake-canvas-host.test-fixture'

const client = vi.hoisted(() => ({ applyOps: vi.fn<typeof applyOps>() }))
vi.mock('../state/canvas-board-client', () => client)

const { useCanvasStore } = await import('../state/canvas-store')
const { applyUserOps } = await import('./apply-user-ops')
const { canvasUndoHistory, forgetCanvasHistory } = await import('./canvas-undo-history')

beforeEach(() => {
  forgetCanvasHistory('b1')
  useCanvasStore.setState(useCanvasStore.getInitialState(), true)
})

describe('applyUserOps', () => {
  it('records one step per accepted batch and none for a rejected one', async () => {
    const board = makeBoard({ items: [makeNote('n1')] })
    useCanvasStore.getState().applyFrame('b1', { type: 'snapshot', board })
    const host = createFakeCanvasHost(board, (frame) =>
      useCanvasStore.getState().applyFrame('b1', frame)
    )
    client.applyOps.mockImplementation(host.applyOps)

    await applyUserOps('b1', [{ op: 'update', id: 'n1', expectedRev: 9, patch: { z: 2 } }]).catch(
      () => undefined
    )
    expect(canvasUndoHistory.popUndo('b1')).toBeUndefined()

    const receipt = await applyUserOps('b1', [
      { op: 'update', id: 'n1', expectedRev: 1, patch: { z: 2 } }
    ])
    expect(receipt.upserted).toHaveLength(1)
    expect(canvasUndoHistory.popUndo('b1')?.undo).toEqual([
      { op: 'update', id: 'n1', expectedRev: 2, patch: { z: 0 } }
    ])
  })
})
