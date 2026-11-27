import { describe, expect, it } from 'vitest'
import { makeFrame, makeNote } from '../state/canvas-board.test-fixture'
import { deleteWhiteboardOps } from './delete-whiteboard-ops'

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
