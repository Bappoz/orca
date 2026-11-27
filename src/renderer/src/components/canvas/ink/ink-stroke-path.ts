import { getStroke } from 'perfect-freehand'
import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'

export const INK_DEFAULT_STROKE_WIDTH = 4
const MIN_HIT_SCREEN_PX = 12

type Point = readonly [number, number, ...number[]]

const at = (point: Point): string => `${round(point[0])},${round(point[1])}`
const round = (value: number): number => Math.round(value * 100) / 100
const between = (a: Point, b: Point): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** The filled outline of a stroke: quadratic curves through the midpoints of perfect-freehand's
 *  polygon. Only a pen stores pressure; without it the library simulates it from speed. */
export function inkOutlinePath(points: readonly CanvasInkPoint[], strokeWidth: number): string {
  const outline = getStroke([...points], {
    size: strokeWidth,
    simulatePressure: points.every((point) => point.length === 2),
    last: true
  })
  const [first] = outline
  if (!first) {
    return ''
  }
  const curves = outline.map(
    (point, index) => `${at(point)} ${at(between(point, outline[(index + 1) % outline.length]))}`
  )
  return `M${at(first)} Q${curves.join(' ')} Z`
}

/** The stored points as a polyline; a dot repeats its point so a round cap still covers it. */
export function inkCentreLinePath(points: readonly CanvasInkPoint[]): string {
  const line = points.length === 1 ? [points[0], points[0]] : points
  return line.map((point, index) => `${index === 0 ? 'M' : 'L'}${at(point)}`).join(' ')
}

/** Hit width in board units. Zoom is rounded down to a half octave, so a pinch re-renders the hit
 *  line only now and then while it never drops under the minimum screen size. */
export function inkHitWidth(strokeWidth: number, zoom: number): number {
  const step = 2 ** (Math.floor(Math.log2(zoom) * 2) / 2)
  return Math.max(strokeWidth, MIN_HIT_SCREEN_PX / step)
}
