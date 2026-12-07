import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { INK_DEFAULT_STROKE_WIDTH } from './ink-stroke-path'

export const INK_ERASE_RADIUS_SCREEN_PX = 8

export type BoardPoint = { x: number; y: number }
type InkItem = Extract<CanvasItem, { kind: 'ink' }>

export function inkEraseReach(stroke: InkItem, zoom: number): number {
  return INK_ERASE_RADIUS_SCREEN_PX / zoom + (stroke.strokeWidth ?? INK_DEFAULT_STROKE_WIDTH) / 2
}

export function bboxOverlapsSegment(
  x: number,
  y: number,
  w: number,
  h: number,
  from: BoardPoint,
  to: BoardPoint,
  reach: number
): boolean {
  return !(
    Math.max(from.x, to.x) < x - reach ||
    Math.min(from.x, to.x) > x + w + reach ||
    Math.max(from.y, to.y) < y - reach ||
    Math.min(from.y, to.y) > y + h + reach
  )
}

export function pointToSegment(point: BoardPoint, a: BoardPoint, b: BoardPoint): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  const along = length === 0 ? 0 : ((point.x - a.x) * dx + (point.y - a.y) * dy) / length
  const t = Math.min(1, Math.max(0, along))
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy)
}

const side = (a: BoardPoint, b: BoardPoint, c: BoardPoint): number =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))

function segmentDistance(a: BoardPoint, b: BoardPoint, c: BoardPoint, d: BoardPoint): number {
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
export function inkStrokeHit(
  stroke: InkItem,
  from: BoardPoint,
  to: BoardPoint,
  zoom: number
): boolean {
  const reach = inkEraseReach(stroke, zoom)
  if (!bboxOverlapsSegment(stroke.x, stroke.y, stroke.w, stroke.h, from, to, reach)) {
    return false
  }
  let previous: BoardPoint | null = null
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
