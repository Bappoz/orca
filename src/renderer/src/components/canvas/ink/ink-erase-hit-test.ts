import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { INK_DEFAULT_STROKE_WIDTH } from './ink-stroke-path'

export const INK_ERASE_RADIUS_SCREEN_PX = 8

type Point = { x: number; y: number }
type InkItem = Extract<CanvasItem, { kind: 'ink' }>

function pointToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const along = length === 0 ? 0 : ((point.x - a.x) * dx + (point.y - a.y) * dy) / length
  const t = Math.min(1, Math.max(0, along))
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy)
}

const side = (a: Point, b: Point, c: Point): number =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) {
    return 0
  }
  return Math.min(
    pointToSegment(a, c, d),
    pointToSegment(b, c, d),
    pointToSegment(c, a, b),
    pointToSegment(d, a, b)
  )
}

/** Whether the eraser's travel from → to (board units) reaches the stroke's stored centre line. */
export function inkStrokeHit(stroke: InkItem, from: Point, to: Point, zoom: number): boolean {
  const reach =
    INK_ERASE_RADIUS_SCREEN_PX / zoom + (stroke.strokeWidth ?? INK_DEFAULT_STROKE_WIDTH) / 2
  if (
    Math.max(from.x, to.x) < stroke.x - reach ||
    Math.min(from.x, to.x) > stroke.x + stroke.w + reach ||
    Math.max(from.y, to.y) < stroke.y - reach ||
    Math.min(from.y, to.y) > stroke.y + stroke.h + reach
  ) {
    return false
  }
  let previous: Point | null = null
  for (const [x, y] of stroke.points) {
    const point = { x: stroke.x + x, y: stroke.y + y }
    // The first pass measures a zero-length segment, which also covers a one-point dot.
    if (segmentDistance(from, to, previous ?? point, point) <= reach) {
      return true
    }
    previous = point
  }
  return false
}
