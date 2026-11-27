import { describe, expect, it } from 'vitest'
import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'
import { simplifyInk } from './ink-simplify'

describe('ink simplification', () => {
  it('removes sub-tolerance bends, preserves both ends and rounds coordinates and pressure', () => {
    expect(
      simplifyInk(
        [
          [0.04, 0.04, 0.234],
          [5, 0.5, 0.5],
          [10.04, 0.04, 0.876]
        ],
        1
      )
    ).toEqual([
      [0, 0, 0.23],
      [10, 0, 0.88]
    ])
    expect(
      simplifyInk(
        [
          [0, 0],
          [5, 0.5],
          [10, 0]
        ],
        4
      )
    ).toEqual([
      [0, 0],
      [5, 0.5],
      [10, 0]
    ])
  })

  it('reduces a long jagged stroke below the cap without losing either end', () => {
    const points = Array.from({ length: 5001 }, (_, i): CanvasInkPoint => [i, i % 2])
    const reduced = simplifyInk(points, 4)
    expect(reduced.length).toBeLessThanOrEqual(2000)
    expect(reduced[0]).toEqual([0, 0])
    expect(reduced.at(-1)).toEqual([5000, 0])
  })
})
