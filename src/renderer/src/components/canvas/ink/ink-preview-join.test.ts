import { expect, it } from 'vitest'
import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'
import { InkPreviewChunks } from './ink-preview-chunks'
import { inkOutlinePath } from './ink-stroke-path'

it.each([
  [false, 131],
  [true, 331]
] satisfies [boolean, number][])(
  'keeps the width-4 simulated-pressure draft from pinching after a join (fast=%s)',
  (fast, cut) => {
    const points = Array.from({ length: 1100 }, (_, i): CanvasInkPoint => [
      fast && i > 200 ? 300 + (i - 200) * 0.5 : i * (fast ? 1.5 : 0.5),
      0
    ])
    const ys = new InkPreviewChunks().update(points).flatMap((chunk) => {
      const numbers = inkOutlinePath(chunk, 4)
        .match(/-?\d+(?:\.\d+)?/g)!
        .map(Number)
      return Array.from({ length: numbers.length / 2 }, (_, i) => ({
        x: numbers[i * 2],
        y: numbers[i * 2 + 1]
      }))
        .filter(({ x }) => x >= cut && x <= cut + 2)
        .map(({ y }) => y)
    })
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(5.1)
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(5.8)
  }
)
