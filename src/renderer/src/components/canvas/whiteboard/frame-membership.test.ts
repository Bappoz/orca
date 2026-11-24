import { describe, expect, it } from 'vitest'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { makeNote } from '../state/canvas-board.test-fixture'
import { whiteboardDragOps } from './frame-membership'

function frame(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  frameId: string | null = null
) {
  const item: CanvasItem = {
    ...makeNote(id, 3),
    kind: 'frame',
    title: id,
    x,
    y,
    w,
    h,
    frameId
  }
  return item
}
function note(id: string, x: number, y: number, frameId: string | null = null): CanvasItem {
  return { ...makeNote(id, 2), x, y, w: 100, h: 100, frameId }
}

describe('whiteboardDragOps', () => {
  it('moves the members of a dragged frame in the same batch', () => {
    const items = [frame('f', 0, 0, 400, 400), note('n', 50, 60, 'f'), note('free', 900, 900)]
    expect(whiteboardDragOps([{ id: 'f', rev: 3, position: { x: 100, y: 200 } }], items)).toEqual([
      { op: 'update', id: 'f', expectedRev: 3, patch: { x: 100, y: 200 } },
      { op: 'update', id: 'n', expectedRev: 2, patch: { x: 150, y: 260 } }
    ])
  })

  it('moves nested members too', () => {
    const items = [
      frame('f', 0, 0, 800, 800),
      frame('g', 10, 10, 300, 300, 'f'),
      note('n', 20, 20, 'g')
    ]
    const ops = whiteboardDragOps([{ id: 'f', rev: 3, position: { x: 5, y: 5 } }], items)
    expect(ops.map((op) => op.op === 'update' && op.id)).toEqual(['f', 'g', 'n'])
    expect(ops[2]).toMatchObject({ patch: { x: 25, y: 25 } })
  })

  it('detaches a node dropped outside every frame', () => {
    const items = [frame('f', 0, 0, 400, 400), note('n', 50, 50, 'f')]
    expect(whiteboardDragOps([{ id: 'n', rev: 2, position: { x: 1000, y: 1000 } }], items)).toEqual(
      [{ op: 'update', id: 'n', expectedRev: 2, patch: { x: 1000, y: 1000, frameId: null } }]
    )
  })

  it('omits frameId while membership is unchanged', () => {
    const items = [frame('f', 0, 0, 400, 400), note('n', 50, 50, 'f')]
    expect(whiteboardDragOps([{ id: 'n', rev: 2, position: { x: 60, y: 70 } }], items)).toEqual([
      { op: 'update', id: 'n', expectedRev: 2, patch: { x: 60, y: 70 } }
    ])
  })

  it('picks the smallest frame containing the node centre', () => {
    const items = [
      frame('big', 0, 0, 1000, 1000),
      frame('small', 100, 100, 200, 200),
      note('n', 900, 900)
    ]
    expect(whiteboardDragOps([{ id: 'n', rev: 2, position: { x: 150, y: 150 } }], items)).toEqual([
      { op: 'update', id: 'n', expectedRev: 2, patch: { x: 150, y: 150, frameId: 'small' } }
    ])
  })

  it('uses the centre, not the corner', () => {
    const items = [frame('f', 0, 0, 200, 200), note('n', 900, 900)]
    expect(whiteboardDragOps([{ id: 'n', rev: 2, position: { x: 160, y: 160 } }], items)).toEqual([
      { op: 'update', id: 'n', expectedRev: 2, patch: { x: 160, y: 160 } }
    ])
  })

  it('skips its own descendant and takes the larger frame covering the drop centre', () => {
    const items = [
      frame('outer', -500, -500, 2000, 2000),
      frame('a', 0, 0, 600, 600),
      frame('b', 300, 300, 100, 100, 'a')
    ]
    const ops = whiteboardDragOps([{ id: 'a', rev: 3, position: { x: 50, y: 50 } }], items)
    expect(ops[0]).toEqual({
      op: 'update',
      id: 'a',
      expectedRev: 3,
      patch: { x: 50, y: 50, frameId: 'outer' }
    })
  })

  it('uses the dragged node revision, not the board snapshot revision', () => {
    const items = [{ ...note('n', 0, 0), rev: 9 }]
    expect(whiteboardDragOps([{ id: 'n', rev: 2, position: { x: 5, y: 5 } }], items)).toEqual([
      { op: 'update', id: 'n', expectedRev: 2, patch: { x: 5, y: 5 } }
    ])
  })

  it('cannot persist a cycle when two overlapping frames move together', () => {
    const items = [frame('a', 0, 0, 200, 200), frame('b', 0, 0, 200, 200)]
    const ops = whiteboardDragOps(
      [
        { id: 'a', rev: 3, position: { x: 10, y: 10 } },
        { id: 'b', rev: 3, position: { x: 10, y: 10 } }
      ],
      items
    )
    const parents = new Map(
      ops.flatMap((op) =>
        op.op === 'update' && op.patch.frameId !== undefined ? [[op.id, op.patch.frameId]] : []
      )
    )
    expect(parents.get('a') === 'b' && parents.get('b') === 'a').toBe(false)
    expect([...parents.values()].filter((id) => id !== null)).toHaveLength(1)
  })

  it('shifts a pane item inside a moved frame once, unless the live path already moves it', () => {
    const pane: CanvasItem = {
      ...makeNote('p', 4),
      kind: 'pane',
      pane: { target: { kind: 'local' }, worktreeId: 'w', tabId: 't', paneKey: 'k' },
      endedAt: null,
      x: 50,
      y: 60,
      frameId: 'f'
    }
    const items = [frame('f', 0, 0, 400, 400), pane]
    const move = [{ id: 'f', rev: 3, position: { x: 10, y: 10 } }]
    expect(whiteboardDragOps(move, items)[1]).toEqual({
      op: 'update',
      id: 'p',
      expectedRev: 4,
      patch: { x: 60, y: 70 }
    })
    expect(whiteboardDragOps(move, items, new Set(['p']))).toHaveLength(1)
  })

  it('nests a frame dropped inside another frame', () => {
    const items = [frame('a', 0, 0, 1000, 1000), frame('b', 2000, 2000, 100, 100)]
    expect(
      whiteboardDragOps([{ id: 'b', rev: 3, position: { x: 400, y: 400 } }], items)[0]
    ).toEqual({
      op: 'update',
      id: 'b',
      expectedRev: 3,
      patch: { x: 400, y: 400, frameId: 'a' }
    })
  })
})
