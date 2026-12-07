import { describe, expect, it } from 'vitest'
import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'
import { makeNote } from '../state/canvas-board.test-fixture'
import { makeInk } from './ink-item.test-fixture'
import { inkEraseReach } from './ink-erase-hit-test'
import { cutInkFragments, cutPolylineByCapsule, inkStrokeAbsolutePoints } from './ink-partial-erase'
import { buildPartialEraseOps } from './ink-partial-erase-ops'

describe('cutPolylineByCapsule', () => {
  it('splits a horizontal stroke in the middle into two exact fragments', () => {
    const stroke = makeInk('line', {
      x: 100,
      y: 200,
      w: 100,
      h: 1,
      points: [
        [0, 0],
        [100, 0]
      ],
      strokeWidth: 2
    })
    // reach at zoom 1 = 8 / 1 + 2 / 2 = 9
    const reach = inkEraseReach(stroke, 1)
    expect(reach).toBe(9)
    const cut = cutPolylineByCapsule(
      inkStrokeAbsolutePoints(stroke),
      { x: 150, y: 180 },
      { x: 150, y: 220 },
      reach
    )
    expect(cut.changed).toBe(true)
    expect(cut.fragments).toEqual([
      [
        [100, 200],
        [141, 200]
      ],
      [
        [159, 200],
        [200, 200]
      ]
    ])
  })

  it('trims the start or end tip into a single shortened fragment', () => {
    const line: CanvasInkPoint[] = [
      [0, 0],
      [100, 0]
    ]
    const trimStart = cutPolylineByCapsule(line, { x: 5, y: 0 }, { x: 5, y: 0 }, 10)
    expect(trimStart).toEqual({
      changed: true,
      fragments: [
        [
          [15, 0],
          [100, 0]
        ]
      ]
    })

    const trimEnd = cutPolylineByCapsule(line, { x: 95, y: 0 }, { x: 95, y: 0 }, 10)
    expect(trimEnd).toEqual({
      changed: true,
      fragments: [
        [
          [0, 0],
          [85, 0]
        ]
      ]
    })
  })

  it('erases a stroke completely when covered by the capsule', () => {
    const line: CanvasInkPoint[] = [
      [0, 0],
      [10, 0]
    ]
    expect(cutPolylineByCapsule(line, { x: 5, y: 0 }, { x: 5, y: 0 }, 10)).toEqual({
      changed: true,
      fragments: []
    })
  })

  it('supports multiple cuts on the same stroke in a single drag', () => {
    const initial: CanvasInkPoint[][] = [
      [
        [0, 0],
        [100, 0]
      ]
    ]
    const first = cutInkFragments(initial, { x: 30, y: -20 }, { x: 30, y: 20 }, 5)
    expect(first.changed).toBe(true)
    expect(first.fragments).toEqual([
      [
        [0, 0],
        [25, 0]
      ],
      [
        [35, 0],
        [100, 0]
      ]
    ])
    const second = cutInkFragments(first.fragments, { x: 70, y: -20 }, { x: 70, y: 20 }, 5)
    expect(second.changed).toBe(true)
    expect(second.fragments).toEqual([
      [
        [0, 0],
        [25, 0]
      ],
      [
        [35, 0],
        [65, 0]
      ],
      [
        [75, 0],
        [100, 0]
      ]
    ])
  })

  it('erases a one-point dot when hit and leaves it untouched when missed', () => {
    const dot: CanvasInkPoint[] = [[50, 50]]
    expect(cutPolylineByCapsule(dot, { x: 40, y: 59 }, { x: 60, y: 59 }, 10)).toEqual({
      changed: true,
      fragments: []
    })
    expect(cutPolylineByCapsule(dot, { x: 40, y: 61 }, { x: 60, y: 61 }, 10)).toEqual({
      changed: false,
      fragments: [[[50, 50]]]
    })
  })

  it('scales cut reach inversely with zoom so 25% and 400% match screen reach', () => {
    const stroke = makeInk('zoom', {
      x: 0,
      y: 0,
      w: 200,
      points: [
        [0, 0],
        [200, 0]
      ],
      strokeWidth: 4
    })
    const abs = inkStrokeAbsolutePoints(stroke)
    // zoom 0.25 -> reach = 8 / 0.25 + 2 = 34; zoom 4 -> reach = 8 / 4 + 2 = 4.
    const wide = cutPolylineByCapsule(
      abs,
      { x: 100, y: -50 },
      { x: 100, y: 50 },
      inkEraseReach(stroke, 0.25)
    )
    expect(wide.fragments).toEqual([
      [
        [0, 0],
        [66, 0]
      ],
      [
        [134, 0],
        [200, 0]
      ]
    ])
    const narrow = cutPolylineByCapsule(
      abs,
      { x: 100, y: -50 },
      { x: 100, y: 50 },
      inkEraseReach(stroke, 4)
    )
    expect(narrow.fragments).toEqual([
      [
        [0, 0],
        [96, 0]
      ],
      [
        [104, 0],
        [200, 0]
      ]
    ])
    // 20 board units above the stroke hits at zoom 0.25 (reach 34) and misses at zoom 4 (reach 4).
    expect(
      cutPolylineByCapsule(abs, { x: 100, y: -20 }, { x: 100, y: -20 }, inkEraseReach(stroke, 0.25))
        .changed
    ).toBe(true)
    expect(
      cutPolylineByCapsule(abs, { x: 100, y: -20 }, { x: 100, y: -20 }, inkEraseReach(stroke, 4))
        .changed
    ).toBe(false)
  })

  it('discards fragments shorter than 1 board unit after a cut instead of leaving stray dots', () => {
    const line: CanvasInkPoint[] = [
      [0, 0],
      [100, 0]
    ]
    // Leaves [0, 0.5] on the left (0.5 < 1 -> dropped) and [20.5, 100] on the right (kept).
    const cut = cutPolylineByCapsule(line, { x: 10.5, y: 0 }, { x: 10.5, y: 0 }, 10)
    expect(cut.changed).toBe(true)
    expect(cut.fragments).toEqual([
      [
        [20.5, 0],
        [100, 0]
      ]
    ])
    // Leaves [0, 1] on the left (1 >= 1 -> kept).
    const exactMin = cutPolylineByCapsule(line, { x: 11, y: 0 }, { x: 11, y: 0 }, 10)
    expect(exactMin.fragments).toEqual([
      [
        [0, 0],
        [1, 0]
      ],
      [
        [21, 0],
        [100, 0]
      ]
    ])
  })

  it('interpolates pen pressure at cut endpoints and keeps 2-tuples when absent', () => {
    const penLine: CanvasInkPoint[] = [
      [0, 0, 0.2],
      [100, 0, 0.8]
    ]
    const cut = cutPolylineByCapsule(penLine, { x: 50, y: -20 }, { x: 50, y: 20 }, 10)
    expect(cut.changed).toBe(true)
    expect(cut.fragments[0]).toEqual([
      [0, 0, 0.2],
      [40, 0, expect.closeTo(0.44, 5)]
    ])
    expect(cut.fragments[1]).toEqual([
      [60, 0, expect.closeTo(0.56, 5)],
      [100, 0, 0.8]
    ])
  })

  it('cuts cleanly through a multi-segment bend without breaking untouched segments', () => {
    const bend: CanvasInkPoint[] = [
      [0, 0],
      [50, 0],
      [100, 0],
      [100, 50]
    ]
    const cut = cutPolylineByCapsule(bend, { x: 100, y: 0 }, { x: 100, y: 0 }, 10)
    expect(cut.changed).toBe(true)
    expect(cut.fragments).toEqual([
      [
        [0, 0],
        [50, 0],
        [90, 0]
      ],
      [
        [100, 10],
        [100, 50]
      ]
    ])
  })

  it('does not split a segment on a zero-length grazing tangent', () => {
    const line: CanvasInkPoint[] = [
      [0, 0],
      [100, 0]
    ]
    const tangent = cutPolylineByCapsule(line, { x: 50, y: 10 }, { x: 50, y: 10 }, 10)
    expect(tangent.changed).toBe(false)
    expect(tangent.fragments).toEqual([line])
  })

  it('is idempotent when re-applying the same irrational cut on pointerup', () => {
    const line: CanvasInkPoint[] = [
      [0, 0],
      [100, 0]
    ]
    const first = cutPolylineByCapsule(line, { x: 50, y: 3 }, { x: 50, y: 3 }, 10)
    expect(first.changed).toBe(true)
    expect(first.fragments).toHaveLength(2)
    const second = cutInkFragments(first.fragments, { x: 50, y: 3 }, { x: 50, y: 3 }, 10)
    expect(second.changed).toBe(false)
    expect(second.fragments).toEqual(first.fragments)
  })
})

describe('buildPartialEraseOps', () => {
  it('emits deletes topmost-first followed by normalized creates lowest-first, skipping locked and non-ink items', () => {
    const low = makeInk('low', {
      x: 10,
      y: 20,
      w: 100,
      z: 1,
      rev: 2,
      frameId: 'frame-1',
      stroke: 'red',
      strokeWidth: 8,
      points: [
        [0, 0, 0.2],
        [100, 0, 0.8]
      ]
    })
    const locked = makeInk('locked', { y: 50, z: 2, locked: true })
    const high = makeInk('high', { x: 0, y: 100, w: 100, z: 3, rev: 4 })
    const note = makeNote('note')
    const ops = buildPartialEraseOps(
      [low, locked, high, note],
      [
        {
          stroke: high,
          fragments: [
            [
              [0, 100],
              [40, 100]
            ]
          ]
        },
        { stroke: locked, fragments: [] },
        {
          stroke: low,
          fragments: [
            [
              [10, 20, 0.2],
              [40, 20, 0.38]
            ],
            [
              [80, 20, 0.62],
              [110, 20, 0.8]
            ]
          ]
        }
      ]
    )
    expect(ops).toEqual([
      { op: 'delete', id: 'high', expectedRev: 4 },
      { op: 'delete', id: 'low', expectedRev: 2 },
      {
        op: 'create',
        item: {
          kind: 'ink',
          x: 10,
          y: 20,
          w: 30,
          h: 1,
          frameId: 'frame-1',
          stroke: 'red',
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
          y: 20,
          w: 30,
          h: 1,
          frameId: 'frame-1',
          stroke: 'red',
          strokeWidth: 8,
          points: [
            [0, 0, 0.62],
            [30, 0, 0.8]
          ]
        }
      },
      {
        op: 'create',
        item: {
          kind: 'ink',
          x: 0,
          y: 100,
          w: 40,
          h: 1,
          frameId: null,
          points: [
            [0, 0],
            [40, 0]
          ]
        }
      }
    ])
  })

  it('skips edits whose rev changed or whose stroke is no longer on the board', () => {
    const current = makeInk('changed', { rev: 2, y: 10 })
    const intact = makeInk('ok', { rev: 1, y: 50 })
    const missing = makeInk('gone', { rev: 1, y: 90 })
    const ops = buildPartialEraseOps(
      [current, intact],
      [
        {
          stroke: { ...current, rev: 1 },
          fragments: [
            [
              [0, 10],
              [40, 10]
            ]
          ]
        },
        {
          stroke: missing,
          fragments: [
            [
              [0, 90],
              [40, 90]
            ]
          ]
        },
        {
          stroke: intact,
          fragments: [
            [
              [0, 50],
              [40, 50]
            ]
          ]
        }
      ]
    )
    expect(ops).toEqual([
      { op: 'delete', id: 'ok', expectedRev: 1 },
      {
        op: 'create',
        item: {
          kind: 'ink',
          x: 0,
          y: 50,
          w: 40,
          h: 1,
          frameId: null,
          points: [
            [0, 0],
            [40, 0]
          ]
        }
      }
    ])
  })
})
