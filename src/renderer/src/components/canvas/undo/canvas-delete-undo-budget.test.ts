import { describe, expect, it } from 'vitest'
import {
  CANVAS_MAX_BOARD_INK_POINTS,
  CANVAS_MAX_ITEMS_PER_BOARD,
  CANVAS_MAX_OPS_PER_APPLY
} from '../../../../../shared/canvas/canvas-model'
import type { CanvasOp } from '../../../../../shared/canvas/canvas-ops'
import { makeBoard, makeNote } from '../state/canvas-board.test-fixture'
import { makeInk } from '../ink/ink-item.test-fixture'
import { inkFragmentsToDrafts } from '../ink/ink-partial-erase-ops'
import { deleteUndoFits, InkEraseUndoBudget } from './canvas-delete-undo-budget'

const splitDrafts = (stroke: ReturnType<typeof makeInk>) =>
  inkFragmentsToDrafts(stroke, [
    [
      [stroke.x, stroke.y],
      [stroke.x + 40, stroke.y]
    ],
    [
      [stroke.x + 60, stroke.y],
      [stroke.x + 100, stroke.y]
    ]
  ])

describe('InkEraseUndoBudget', () => {
  it('returns board when splitting would exceed CANVAS_MAX_ITEMS_PER_BOARD', () => {
    const stroke = makeInk('s1')
    const budget = new InkEraseUndoBudget('b1', CANVAS_MAX_ITEMS_PER_BOARD, stroke.points.length)
    expect(budget.admit(stroke, splitDrafts(stroke))).toBe('board')
    // Whole erase (0 fragments) shrinks item count and still fits.
    expect(budget.admit(stroke, [])).toBe('ok')
  })

  it('returns board when splitting would exceed CANVAS_MAX_BOARD_INK_POINTS', () => {
    const stroke = makeInk('s1')
    const budget = new InkEraseUndoBudget('b1', 10, CANVAS_MAX_BOARD_INK_POINTS)
    // Original has 2 points; 2 fragments have 4 points (+2 > 100_000).
    expect(budget.admit(stroke, splitDrafts(stroke))).toBe('board')
  })

  it('frees op capacity when a stale stroke is removed at the 200-op limit', () => {
    const budget = new InkEraseUndoBudget('b1', 300, 600)
    for (let i = 0; i < CANVAS_MAX_OPS_PER_APPLY; i++) {
      expect(budget.admit(makeInk(`s${i}`), [])).toBe('ok')
    }
    expect(budget.admit(makeInk('overflow'), [])).toBe('ops')
    budget.remove('s0')
    expect(budget.admit(makeInk('overflow'), [])).toBe('ok')
  })
})

describe('deleteUndoFits', () => {
  it('rejects a split batch that exceeds CANVAS_MAX_ITEMS_PER_BOARD', () => {
    const stroke = makeInk('s0')
    const fillers = Array.from({ length: CANVAS_MAX_ITEMS_PER_BOARD - 1 }, (_, i) =>
      makeNote(`n${i}`)
    )
    const board = makeBoard({ items: [stroke, ...fillers] })
    const drafts = splitDrafts(stroke)
    expect(
      deleteUndoFits(board, [
        { op: 'delete', id: stroke.id, expectedRev: stroke.rev },
        ...drafts.map((item): CanvasOp => ({ op: 'create', item }))
      ])
    ).toBe(false)
  })

  it('rejects a split batch that exceeds CANVAS_MAX_BOARD_INK_POINTS', () => {
    const bigPoints: [number, number][] = Array.from({ length: 2000 }, (_, i) => [i, 0])
    const inks = Array.from({ length: 50 }, (_, i) =>
      makeInk(`ink-${i}`, { y: i * 10, w: 1999, points: bigPoints })
    )
    const board = makeBoard({ items: inks })
    // 50 * 2000 = 100_000 points; replacing ink-0 (2000) with two fragments totaling 2001 exceeds cap.
    const leftPoints: [number, number][] = Array.from({ length: 1000 }, (_, i) => [i, 0])
    const rightPoints: [number, number][] = Array.from({ length: 1001 }, (_, i) => [i, 0])
    expect(
      deleteUndoFits(board, [
        { op: 'delete', id: 'ink-0', expectedRev: 1 },
        {
          op: 'create',
          item: { kind: 'ink', x: 0, y: 0, w: 999, h: 1, frameId: null, points: leftPoints }
        },
        {
          op: 'create',
          item: { kind: 'ink', x: 1000, y: 0, w: 1000, h: 1, frameId: null, points: rightPoints }
        }
      ])
    ).toBe(false)
  })
})
