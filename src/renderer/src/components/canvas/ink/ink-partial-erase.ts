import type { CanvasInkPoint, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { pointToSegment, type BoardPoint } from './ink-erase-hit-test'

export const INK_MIN_FRAGMENT_POINTS = 2
export const INK_MIN_FRAGMENT_LENGTH = 1

const CUT_EPS = 1e-9

export type InkItem = Extract<CanvasItem, { kind: 'ink' }>

export function inkStrokeAbsolutePoints(stroke: InkItem): CanvasInkPoint[] {
  return stroke.points.map(([x, y, pressure]): CanvasInkPoint =>
    pressure === undefined ? [stroke.x + x, stroke.y + y] : [stroke.x + x, stroke.y + y, pressure]
  )
}

function clipSlab(
  v0: number,
  dv: number,
  minVal: number,
  maxVal: number,
  lo: number,
  hi: number
): [number, number] | null {
  if (dv === 0) {
    return v0 >= minVal && v0 <= maxVal ? [lo, hi] : null
  }
  const a = (minVal - v0) / dv
  const b = (maxVal - v0) / dv
  const nextLo = Math.max(lo, Math.min(a, b))
  const nextHi = Math.min(hi, Math.max(a, b))
  return nextLo <= nextHi ? [nextLo, nextHi] : null
}

function segmentDiskInterval(
  a: BoardPoint,
  b: BoardPoint,
  center: BoardPoint,
  radius: number
): [number, number] | null {
  const vx = b.x - a.x
  const vy = b.y - a.y
  const wx = a.x - center.x
  const wy = a.y - center.y
  const aa = vx * vx + vy * vy
  const cc = wx * wx + wy * wy - radius * radius
  if (aa === 0) {
    return cc <= 0 ? [0, 1] : null
  }
  const bb = wx * vx + wy * vy
  const disc = bb * bb - aa * cc
  if (disc < 0) {
    return null
  }
  const root = Math.sqrt(disc)
  const lo = Math.max(0, (-bb - root) / aa)
  const hi = Math.min(1, (-bb + root) / aa)
  return lo <= hi ? [lo, hi] : null
}

function segmentRectInterval(
  a: BoardPoint,
  b: BoardPoint,
  from: BoardPoint,
  to: BoardPoint,
  radius: number
): [number, number] | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (length === 0) {
    return null
  }
  const ux = dx / length
  const uy = dy / length
  const nx = -uy
  const ny = ux
  const wx = a.x - from.x
  const wy = a.y - from.y
  const vx = b.x - a.x
  const vy = b.y - a.y
  const along = clipSlab(wx * ux + wy * uy, vx * ux + vy * uy, 0, length, 0, 1)
  if (!along) {
    return null
  }
  return clipSlab(wx * nx + wy * ny, vx * nx + vy * ny, -radius, radius, along[0], along[1])
}

/** Exact interval [t0, t1] of segment a→b inside the convex capsule dist(P, from→to) <= reach. */
export function cutSegmentByCapsule(
  a: BoardPoint,
  b: BoardPoint,
  from: BoardPoint,
  to: BoardPoint,
  reach: number
): [number, number] | null {
  let lo = Infinity
  let hi = -Infinity
  const include = (interval: [number, number] | null): void => {
    if (interval) {
      lo = Math.min(lo, interval[0])
      hi = Math.max(hi, interval[1])
    }
  }
  include(segmentDiskInterval(a, b, from, reach))
  include(segmentDiskInterval(a, b, to, reach))
  include(segmentRectInterval(a, b, from, to, reach))
  if (lo > hi) {
    return null
  }
  const degenerate = Math.hypot(b.x - a.x, b.y - a.y) <= CUT_EPS
  if (!degenerate && hi - lo <= CUT_EPS) {
    return null
  }
  return [lo, hi]
}

function lerpInkPoint(a: CanvasInkPoint, b: CanvasInkPoint, t: number): CanvasInkPoint {
  const x = a[0] + (b[0] - a[0]) * t
  const y = a[1] + (b[1] - a[1]) * t
  const pa = a[2]
  const pb = b[2]
  if (pa !== undefined && pb !== undefined) {
    return [x, y, Math.min(1, Math.max(0, pa + (pb - pa) * t))]
  }
  const pressure = pa ?? pb
  return pressure === undefined ? [x, y] : [x, y, pressure]
}

function sameXY(a: CanvasInkPoint, b: CanvasInkPoint): boolean {
  return Math.abs(a[0] - b[0]) <= CUT_EPS && Math.abs(a[1] - b[1]) <= CUT_EPS
}

function polylineLength(points: readonly CanvasInkPoint[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  }
  return total
}

export function keepInkFragment(points: readonly CanvasInkPoint[]): boolean {
  return (
    points.length >= INK_MIN_FRAGMENT_POINTS && polylineLength(points) >= INK_MIN_FRAGMENT_LENGTH
  )
}

function pushUnique(target: CanvasInkPoint[], point: CanvasInkPoint): void {
  const last = target.at(-1)
  if (!last || !sameXY(last, point)) {
    target.push(point)
  }
}

export function cutPolylineByCapsule(
  points: readonly CanvasInkPoint[],
  from: BoardPoint,
  to: BoardPoint,
  reach: number
): { changed: boolean; fragments: CanvasInkPoint[][] } {
  if (points.length === 0) {
    return { changed: false, fragments: [] }
  }
  if (points.length === 1) {
    const hit = pointToSegment({ x: points[0][0], y: points[0][1] }, from, to) <= reach
    return hit ? { changed: true, fragments: [] } : { changed: false, fragments: [[points[0]]] }
  }
  const fragments: CanvasInkPoint[][] = []
  let current: CanvasInkPoint[] | null = null
  let changed = false
  const flush = (): void => {
    if (current) {
      fragments.push(current)
      current = null
    }
  }
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const cut = cutSegmentByCapsule({ x: a[0], y: a[1] }, { x: b[0], y: b[1] }, from, to, reach)
    if (!cut) {
      if (!current) {
        current = [a, b]
      } else {
        pushUnique(current, b)
      }
      continue
    }
    changed = true
    const [t0, t1] = cut
    if (t0 <= CUT_EPS && t1 >= 1 - CUT_EPS) {
      flush()
    } else if (t0 <= CUT_EPS) {
      flush()
      current = [lerpInkPoint(a, b, t1), b]
    } else if (t1 >= 1 - CUT_EPS) {
      const endPoint = lerpInkPoint(a, b, t0)
      if (!current) {
        current = [a, endPoint]
      } else {
        pushUnique(current, endPoint)
      }
      flush()
    } else {
      const leftEnd = lerpInkPoint(a, b, t0)
      if (!current) {
        current = [a, leftEnd]
      } else {
        pushUnique(current, leftEnd)
      }
      flush()
      current = [lerpInkPoint(a, b, t1), b]
    }
  }
  flush()
  if (!changed) {
    return { changed: false, fragments: [[...points]] }
  }
  return { changed: true, fragments: fragments.filter(keepInkFragment) }
}

export function cutInkFragments(
  fragments: readonly (readonly CanvasInkPoint[])[],
  from: BoardPoint,
  to: BoardPoint,
  reach: number
): { changed: boolean; fragments: CanvasInkPoint[][] } {
  let changed = false
  const next: CanvasInkPoint[][] = []
  for (const fragment of fragments) {
    const cut = cutPolylineByCapsule(fragment, from, to, reach)
    if (cut.changed) {
      changed = true
    }
    next.push(...cut.fragments)
  }
  return { changed, fragments: next }
}
