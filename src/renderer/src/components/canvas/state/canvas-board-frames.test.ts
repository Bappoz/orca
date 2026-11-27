import { describe, expect, it } from 'vitest'
import { applyCanvasBoardFrame, isCanvasFrameGap } from './canvas-board-frames'
import { makeBoard, makeNote } from './canvas-board.test-fixture'

const { items: _items, ...meta } = makeBoard()

describe('applyCanvasBoardFrame', () => {
  it('replaces the board on snapshot', () => {
    const board = makeBoard()
    expect(applyCanvasBoardFrame(null, { type: 'snapshot', board })).toBe(board)
  })

  it('ignores changes that arrive before a snapshot', () => {
    expect(
      applyCanvasBoardFrame(null, { type: 'changes', rev: 2, upserted: [], removed: [] })
    ).toBeNull()
  })

  it('drops changes at or below the current rev', () => {
    const board = makeBoard({ rev: 5 })
    const stale = { type: 'changes' as const, rev: 5, upserted: [makeNote('x')], removed: [] }
    expect(applyCanvasBoardFrame(board, stale)).toBe(board)
  })

  it('upserts and removes items and applies board fields', () => {
    const board = makeBoard({ rev: 5, items: [makeNote('a'), makeNote('b')] })
    const next = applyCanvasBoardFrame(board, {
      type: 'changes',
      rev: 6,
      upserted: [makeNote('b', 2), makeNote('c')],
      removed: ['a'],
      meta: { ...meta, name: 'Renamed', rev: 6 }
    })
    expect(next?.items.map((item) => [item.id, item.rev])).toEqual([
      ['b', 2],
      ['c', 1]
    ])
    expect(next?.name).toBe('Renamed')
    expect(next?.rev).toBe(6)
  })

  it('advances rev on item-only changes', () => {
    const next = applyCanvasBoardFrame(makeBoard({ rev: 5 }), {
      type: 'changes',
      rev: 6,
      upserted: [makeNote('a')],
      removed: []
    })
    expect(next?.rev).toBe(6)
  })

  it('does not apply a delta that skips a rev and reports the gap', () => {
    const board = makeBoard({ rev: 5 })
    const skipping = { type: 'changes' as const, rev: 7, upserted: [makeNote('a')], removed: [] }
    expect(applyCanvasBoardFrame(board, skipping)).toBe(board)
    expect(isCanvasFrameGap(board, skipping)).toBe(true)
    expect(isCanvasFrameGap(board, { ...skipping, rev: 6 })).toBe(false)
    expect(isCanvasFrameGap(board, { ...skipping, rev: 5 })).toBe(false)
    expect(isCanvasFrameGap(null, skipping)).toBe(false)
  })

  it('returns null once the board is deleted', () => {
    expect(applyCanvasBoardFrame(makeBoard(), { type: 'deleted' })).toBeNull()
  })

  it('keeps the board when the stream ends', () => {
    const board = makeBoard()
    expect(applyCanvasBoardFrame(board, { type: 'end' })).toBe(board)
  })
})
