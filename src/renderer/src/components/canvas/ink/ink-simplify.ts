import {
  CANVAS_MAX_INK_POINTS,
  type CanvasInkPoint
} from '../../../../../shared/canvas/canvas-model'

function distanceSquared(
  point: CanvasInkPoint,
  start: CanvasInkPoint,
  end: CanvasInkPoint
): number {
  const dx = end[0] - start[0]
  const dy = end[1] - start[1]
  const length = dx * dx + dy * dy
  const t =
    length === 0
      ? 0
      : Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / length))
  return (point[0] - start[0] - t * dx) ** 2 + (point[1] - start[1] - t * dy) ** 2
}

function simplify(points: readonly CanvasInkPoint[], tolerance: number): CanvasInkPoint[] | null {
  if (points.length < 3) {
    return [...points]
  }
  const kept = new Uint8Array(points.length)
  kept[0] = 1
  kept[points.length - 1] = 1
  let count = 2
  const spans: [number, number][] = [[0, points.length - 1]]
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [start, end] = span
    let farthest = -1
    let largest = tolerance * tolerance
    const middle = (start + end) / 2
    for (let index = start + 1; index < end; index++) {
      const distance = distanceSquared(points[index], points[start], points[end])
      if (
        distance > largest ||
        (distance === largest &&
          farthest !== -1 &&
          Math.abs(index - middle) < Math.abs(farthest - middle))
      ) {
        farthest = index
        largest = distance
      }
    }
    if (farthest === -1) {
      continue
    }
    kept[farthest] = 1
    if (++count > CANVAS_MAX_INK_POINTS) {
      return null
    }
    spans.push([start, farthest], [farthest, end])
  }
  return points.filter((_point, index) => kept[index] === 1)
}

export function simplifyInk(points: readonly CanvasInkPoint[], zoom: number): CanvasInkPoint[] {
  let tolerance = 0.75 / zoom
  let reduced = simplify(points, tolerance)
  while (!reduced) {
    tolerance *= 2
    reduced = simplify(points, tolerance)
  }
  return reduced.map(([x, y, pressure]): CanvasInkPoint => {
    const point: [number, number] = [Math.round(x * 10) / 10, Math.round(y * 10) / 10]
    return pressure === undefined ? point : [...point, Math.round(pressure * 100) / 100]
  })
}
